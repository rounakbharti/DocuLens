import { randomInt, randomUUID } from 'node:crypto';
import { ApiError, ChatEvent, ConversationDetail, DocumentDetail } from '@doculens/shared';
import pg from 'pg';
import request from 'supertest';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
  vi,
} from 'vitest';
import type { Embedder } from '../../src/ai/types.js';
import { createApp } from '../../src/app.js';
import { saveTurn } from '../../src/conversations/store.js';
import { deleteDocument } from '../../src/documents/store.js';
import { startIngestQueue, type IngestQueue } from '../../src/ingestion/queue.js';
import { createIngestWorker } from '../../src/ingestion/worker.js';
import { createLogger } from '../../src/lib/logger.js';
import { fakeAi, fakeEmbedder, fakeLlm, quoteBestSentence, sourcesIn } from '../fixtures/ai.js';
import { connect } from './helpers.js';

const WEB_ORIGIN = 'http://localhost:3000';
const PASSWORD = 'correct horse battery';

const db = connect();
const admin = new pg.Client({ connectionString: inject('adminUrl') });
let logs = '';
const logger = createLogger('trace', { write: (line) => void (logs += line) });
let queue: IngestQueue;
let app: ReturnType<typeof createApp>;
let me: { email: string; cookie: string };
/** Holds back documents with this text while they are being embedded. */
let heldBack: { text: string; release: () => void; until: Promise<void> } | undefined;

function holdBack(text: string) {
  let release = () => {};
  const until = new Promise<void>((resolve) => (release = resolve));
  heldBack = { text, release, until };
  return release;
}

const embedder: Embedder = {
  ...fakeEmbedder,
  async embedDocuments(texts, options) {
    if (heldBack && texts.some((text) => text.includes(heldBack?.text ?? ''))) await heldBack.until;
    return fakeEmbedder.embedDocuments(texts, options);
  },
};
const llm = fakeLlm({
  answer: (prompt) => {
    if (!prompt.user.includes('In your own words')) return quoteBestSentence(prompt);
    const [source] = sourcesIn(prompt);
    const citations = [{ source: 'S1', quote: source?.text.split('\n').at(-1) }];
    return { answerable: true, sentences: [{ text: 'It has a code name.', citations }] };
  },
});

async function signUp() {
  const email = `${randomUUID()}@example.com`;
  const res = await request(app)
    .post('/auth/signup')
    .set('Origin', WEB_ORIGIN)
    .send({ email, password: PASSWORD });
  const [cookie = ''] = (res.headers['set-cookie'] as unknown as string[])[0]?.split(';') ?? [];
  return { email, cookie };
}

const send = (method: 'get' | 'post' | 'delete', path: string, who = me) =>
  request(app)[method](path).set('Origin', WEB_ORIGIN).set('Cookie', who.cookie);

async function upload(filename: string, text: string, documentId?: string) {
  const req = send('post', '/documents');
  if (documentId) void req.field('documentId', documentId);
  const res = await req.attach('file', Buffer.from(text), filename);
  expect(res.status).toBe(201);
  return DocumentDetail.parse(res.body);
}

const readDocument = async (id: string) =>
  DocumentDetail.parse((await send('get', `/documents/${id}`)).body);

const settled = (id: string, status: 'processing' | 'ready' | 'failed' = 'ready') =>
  vi.waitFor(
    async () => {
      const document = await readDocument(id);
      expect(document.latestVersion.status).toBe(status);
      return document;
    },
    { timeout: 20_000, interval: 50 },
  );

async function ask(content: string, conversationId?: string) {
  const id = conversationId ?? ((await send('post', '/conversations')).body as { id: string }).id;
  const res = await send('post', `/conversations/${id}/messages`).send({ content });
  const last = res.text.trim().split('\n\n').at(-1) ?? '';
  const event = ChatEvent.parse(JSON.parse(last.replace(/^event: \w+\ndata: /, '')));
  if (event.type !== 'done') throw new Error(`The answer ended with ${event.type}`);
  return { id, message: event.message };
}

const readConversation = async (id: string) =>
  ConversationDetail.parse((await send('get', `/conversations/${id}`)).body);

/** A word that is nowhere else, and that has no ending the text search could cut off. */
const uniqueWord = () => Array.from({ length: 16 }, () => 'bcdfghjk'[randomInt(8)]).join('');

/** Looks in every column of every table, including files, search data and the job queue. */
async function tablesWith(...texts: string[]): Promise<string[]> {
  const patterns = texts.flatMap((text) => [`%${text}%`, `%${Buffer.from(text).toString('hex')}%`]);
  const { rows: tables } = await admin.query<{ name: string }>(
    `select format('%I.%I', table_schema, table_name) as name from information_schema.tables
     where table_type = 'BASE TABLE' and table_schema not in ('pg_catalog', 'information_schema')`,
  );
  const found: string[] = [];
  for (const { name } of tables) {
    const { rowCount } = await admin.query(
      `select from ${name} as t where t::text ilike any ($1) limit 1`,
      [patterns],
    );
    if (rowCount) found.push(name.replace('public.', ''));
  }
  return found.sort();
}

beforeAll(async () => {
  await admin.connect();
});
beforeEach(async () => {
  await admin.query(`delete from pgboss.job`).catch(() => {});
  logs = '';
  queue = await startIngestQueue(inject('appUrl'), logger, { retryDelay: 1 });
  await queue.process(
    createIngestWorker(
      { db, embedder, llm, logger, maxCharacters: 10_000, maxVisualPages: 60 },
      queue,
    ),
  );
  app = createApp({
    env: { WEB_ORIGIN, TRUST_PROXY_HOPS: 1 },
    logger,
    db,
    queue,
    ai: { ...fakeAi, llm },
    limits: { authAttemptsPerMinute: 1000, uploadsPerMinute: 1000, questionsPerMinute: 1000 },
  });
  me = await signUp();
});
afterEach(async () => {
  heldBack?.release();
  heldBack = undefined;
  await queue.stop();
});
afterAll(async () => {
  await admin.end();
  await db.close();
});

describe('a new version', { timeout: 30_000 }, () => {
  const V1 = 'The monthly rent is 900 dollars.';
  const V2 = 'The monthly rent is 950 dollars.';
  const QUESTION = 'What is the monthly rent?';

  it('answers from the old version until the new one is ready, and then only from that', async () => {
    const { id } = await upload('Lease.txt', V1);
    await settled(id);

    const release = holdBack('950');
    await upload('Lease.txt', V2, id);
    await settled(id, 'processing');
    const before = await ask(QUESTION);
    expect(before.message.content).toBe(`${V1} [1]`);
    expect(before.message.citations).toMatchObject([{ versionNo: 1 }]);

    release();
    await settled(id);
    const after = await ask(QUESTION);
    expect(after.message.content).toBe(`${V2} [1]`);
    expect(after.message.citations).toMatchObject([{ versionNo: 2, quote: V2 }]);

    // The earlier answer still shows what it was based on.
    const [, earlier] = (await readConversation(before.id)).messages;
    expect(earlier?.citations).toMatchObject([{ versionNo: 1, quote: V1, passage: null }]);
  });

  it('leaves the old version in use when the new one fails', async () => {
    const { id } = await upload('Lease.txt', V1);
    await settled(id);
    await upload('Lease.txt', 'far too long '.repeat(1_000), id);
    expect((await settled(id, 'failed')).activeVersion?.versionNo).toBe(1);
    expect((await ask(QUESTION)).message.content).toBe(`${V1} [1]`);

    // There is nothing before the version in use, and the failed one is not old.
    const { body } = await send('delete', `/documents/${id}/versions/old`);
    expect(DocumentDetail.parse(body).versions).toHaveLength(2);
  });

  it('can have the versions before it deleted, with what was quoted from them', async () => {
    const { id } = await upload('Lease.txt', V1);
    await settled(id);
    const { id: conversation } = await ask(QUESTION);
    await upload('Lease.txt', V2, id);
    await settled(id);

    const other = await signUp();
    expect((await send('delete', `/documents/${id}/versions/old`, other)).status).toBe(404);

    const res = await send('delete', `/documents/${id}/versions/old`);
    expect(res.status).toBe(200);
    const document = DocumentDetail.parse(res.body);
    expect(document.versions.map(({ versionNo }) => versionNo)).toEqual([2]);
    expect(document.activeVersion?.versionNo).toBe(2);
    const [, answer] = (await readConversation(conversation)).messages;
    expect(answer?.citations).toMatchObject([
      { documentId: id, documentTitle: 'Lease', versionId: null, versionNo: null, quote: null },
    ]);
    expect((await ask(QUESTION)).message.content).toBe(`${V2} [1]`);
  });
});

describe('gone means gone', { timeout: 30_000 }, () => {
  it('leaves nothing of a deleted document in the database or the logs', async () => {
    const word = uniqueWord();
    const { id } = await upload(`Project ${word}.txt`, `The project has the code name ${word}.`);
    await settled(id);
    const { id: conversation, message } = await ask('In your own words, is there a code name?');
    expect(message.status).toBe('answered');
    // Proves that the search would find it.
    expect(await tablesWith(word)).toEqual([
      'chunks',
      'citations',
      'document_versions',
      'documents',
      'file_blobs',
    ]);

    expect((await send('delete', `/documents/${id}`)).status).toBe(204);
    expect(await tablesWith(word, id)).toEqual([]);
    const { messages } = await readConversation(conversation);
    expect(messages[1]?.content).toBe('It has a code name. [1]');
    expect(messages[1]?.citations).toEqual([
      {
        position: 1,
        documentId: null,
        documentTitle: null,
        versionId: null,
        versionNo: null,
        page: null,
        quote: null,
        section: null,
        passage: null,
      },
    ]);
    expect(logs).toContain('document processed');
    expect(logs).not.toContain(word);
  });

  it('can take along the conversations with answers from the document', async () => {
    const word = uniqueWord();
    const { id } = await upload('Plan.txt', `The project has the code name ${word}.`);
    const other = await upload('Lease.txt', 'The monthly rent is 900 dollars.');
    await settled(id);
    await settled(other.id);
    // This answer repeats the document, which only goes away with the conversation.
    const quoting = await ask('Which code name does the project have?');
    expect(quoting.message.content).toContain(word);
    const unrelated = await ask('What is the monthly rent?');

    const res = await send('delete', `/documents/${id}`).send({ deleteConversations: true });
    expect(res.status).toBe(204);
    expect(await tablesWith(word)).toEqual([]);
    expect((await send('get', `/conversations/${quoting.id}`)).status).toBe(404);
    expect((await readConversation(unrelated.id)).messages).toHaveLength(2);
  });

  it('stops processing a document that is deleted and removes its job', async () => {
    const word = uniqueWord();
    const release = holdBack(word);
    const { id, latestVersion } = await upload('Plan.txt', `The code name is ${word}.`);
    await settled(id, 'processing');
    expect(await tablesWith(latestVersion.id)).toContain('pgboss.job_common');

    expect((await send('delete', `/documents/${id}`)).status).toBe(204);
    expect(await tablesWith(word, latestVersion.id)).toEqual([]);
    release();
    await queue.stop();
    expect(await tablesWith(word, latestVersion.id)).toEqual([]);
  });

  it('keeps no quote when the document is deleted while the answer is being saved', async () => {
    const word = uniqueWord();
    const { id, latestVersion } = await upload('Plan.txt', `The code name is ${word}.`);
    await settled(id);
    const { id: userId } = (await send('get', '/auth/me')).body as { id: string };
    const { id: conversationId } = (await send('post', '/conversations')).body as { id: string };
    const { rows } = await admin.query<{ id: string }>(
      'select id from chunks where document_id = $1',
      [id],
    );
    const citation = {
      position: 1,
      chunkId: rows[0]?.id ?? '',
      documentId: id,
      documentTitle: `Plan ${word}`,
      versionId: latestVersion.id,
      versionNo: 1,
      page: null,
      quote: `The code name is ${word}.`,
      section: null,
      passage: null,
    };

    let deleted: Promise<void> | undefined;
    await db.withUser(userId, async (tx) => {
      await saveTurn(tx, {
        conversationId,
        userId,
        question: 'Is there a code name?',
        askedAt: new Date(),
        answer: { content: 'There is. [1]', status: 'answered', citations: [citation] },
      });
      // Starts before the answer is committed, so it can't see the quote yet.
      deleted = db.withUser(userId, (other) => deleteDocument(other, queue, id));
      await new Promise((resolve) => setTimeout(resolve, 300));
    });
    await deleted;
    expect((await readConversation(conversationId)).messages).toHaveLength(2);
    expect(await tablesWith(word)).toEqual([]);
  });

  it('removes a conversation with its messages and quotes, but not the document', async () => {
    const word = uniqueWord();
    const { id } = await upload('Plan.txt', `The code name is ${word}.`);
    await settled(id);
    const { id: conversation } = await ask('What is the code name?');
    expect(await tablesWith(word)).toEqual(['chunks', 'citations', 'file_blobs', 'messages']);

    expect((await send('delete', `/conversations/${conversation}`)).status).toBe(204);
    expect(await tablesWith(word)).toEqual(['chunks', 'file_blobs']);
    expect(await tablesWith(conversation)).toEqual([]);
  });
});

describe('deleting an account', { timeout: 30_000 }, () => {
  const remove = (body: object, who = me) => send('delete', '/auth/me', who).send(body);

  it('asks for the right email and password', async () => {
    const other = await signUp();
    const attempts = [
      [{ email: other.email, password: PASSWORD }, 403, 'email'],
      [{ email: me.email, password: 'not the password' }, 403, 'password'],
      [{ email: me.email }, 400, 'password'],
    ] as const;
    for (const [body, status, field] of attempts) {
      const res = await remove(body);
      expect(res.status).toBe(status);
      expect(Object.keys(ApiError.parse(res.body).error.fields ?? {})).toEqual([field]);
    }
    expect((await request(app).delete('/auth/me').set('Origin', WEB_ORIGIN)).status).toBe(401);
    expect((await send('get', '/auth/me')).status).toBe(200);
  });

  it('removes everything the user has, and nothing of anyone else', async () => {
    const bystander = await signUp();
    const word = uniqueWord();
    const { body: user } = await send('get', '/auth/me');
    const { id: userId } = user as { id: string };
    const { id } = await upload(`Plan ${word}.txt`, `The code name is ${word}.`);
    await settled(id);
    await ask(`Is ${word} the code name?`);
    holdBack('unfinished');
    const { id: unfinished } = await upload('Draft.txt', `An unfinished draft about ${word}.`);
    await settled(unfinished, 'processing');

    const res = await remove({ email: me.email.toUpperCase(), password: PASSWORD });
    expect(res.status).toBe(204);
    expect(res.headers['set-cookie']).toEqual([expect.stringMatching(/^dl_session=;/)]);
    expect(await tablesWith(word, userId, me.email)).toEqual([]);
    expect((await send('get', '/auth/me')).status).toBe(401);
    expect((await send('get', '/auth/me', bystander)).status).toBe(200);
    expect(logs).not.toContain(word);
    expect(logs).not.toContain(me.email);

    const again = await request(app)
      .post('/auth/login')
      .set('Origin', WEB_ORIGIN)
      .send({ email: me.email, password: PASSWORD });
    expect(again.status).toBe(401);
  });
});
