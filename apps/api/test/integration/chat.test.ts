import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { ApiError, ChatEvent, ConversationDetail, ConversationList } from '@doculens/shared';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { QuotaExhausted } from '../../src/ai/retry.js';
import type { Llm, Prompt } from '../../src/ai/types.js';
import { createApp } from '../../src/app.js';
import { hashToken } from '../../src/auth/sessions.js';
import type { Limits } from '../../src/config/limits.js';
import * as schema from '../../src/db/schema.js';
import { deleteDocument } from '../../src/documents/store.js';
import { createLogger } from '../../src/lib/logger.js';
import { NOT_FOUND, NOTHING_TO_SEARCH } from '../../src/rag/answer.js';
import {
  fakeAi,
  fakeEmbedder,
  fakeLlm,
  quoteBestSentence,
  sourcesIn,
  type FakeLlmOptions,
} from '../fixtures/ai.js';
import { unusedQueue } from '../fixtures/queue.js';
import { connect } from './helpers.js';

const WEB_ORIGIN = 'http://localhost:3000';
const db = connect();
const logger = createLogger('silent');

const buildApp = (llm: Llm, limits: Partial<Limits> = {}, ai = fakeAi, log = logger) =>
  createApp({
    env: { WEB_ORIGIN, TRUST_PROXY_HOPS: 1 },
    logger: log,
    db,
    queue: unusedQueue,
    ai: { ...ai, llm },
    limits: { questionsPerMinute: 1000, ...limits },
  });
const app = buildApp(fakeLlm());

interface User {
  id: string;
  cookie: string;
}
let user: User;

async function createUser(): Promise<User> {
  const id = randomUUID();
  const token = randomUUID();
  await db.withUser(id, async (tx) => {
    await tx
      .insert(schema.users)
      .values({ id, email: `${id}@example.com`, passwordHash: 'unused' });
    await tx
      .insert(schema.sessions)
      .values({ id: hashToken(token), userId: id, expiresAt: new Date(Date.now() + 60_000) });
  });
  return { id, cookie: `dl_session=${token}` };
}

/** Adds a version with the given passages, one per page, and makes it the active one. */
async function addVersion(owner: User, title: string, passages: string[], documentId?: string) {
  return db.withUser(owner.id, async (tx) => {
    const id = documentId ?? randomUUID();
    const versionId = randomUUID();
    if (!documentId) await tx.insert(schema.documents).values({ id, userId: owner.id, title });
    await tx.insert(schema.documentVersions).values({
      id: versionId,
      documentId: id,
      userId: owner.id,
      versionNo: documentId ? 2 : 1,
      filename: `${title}.pdf`,
      mime: 'application/pdf',
      sizeBytes: 1,
      sha256: versionId,
      status: 'ready',
    });
    const embeddings = await fakeEmbedder.embedDocuments(passages);
    await tx.insert(schema.chunks).values(
      passages.map((text, ordinal) => ({
        versionId,
        documentId: id,
        userId: owner.id,
        ordinal,
        text,
        contextHeader: title,
        sectionPath: 'Terms',
        pageStart: ordinal + 1,
        pageEnd: ordinal + 1,
        tokenCount: 10,
        embedding: embeddings[ordinal],
      })),
    );
    await tx
      .update(schema.documents)
      .set({ activeVersionId: versionId })
      .where(eq(schema.documents.id, id));
    return { id, versionId };
  });
}

const as = (who: User, target = app) => {
  const send = (method: 'get' | 'post' | 'patch' | 'delete') => (path: string) =>
    request(target)[method](path).set('Origin', WEB_ORIGIN).set('Cookie', who.cookie);
  return { get: send('get'), post: send('post'), patch: send('patch'), delete: send('delete') };
};

async function startConversation(who = user): Promise<string> {
  const res = await as(who).post('/conversations');
  expect(res.status).toBe(201);
  return (res.body as { id: string }).id;
}

const read = async (id: string, who = user) =>
  ConversationDetail.parse((await as(who).get(`/conversations/${id}`)).body);

function parseEvents(body: string): ChatEvent[] {
  return body
    .split('\n\n')
    .filter((block) => block.startsWith('event:'))
    .map((block) => {
      const [event = '', data = ''] = block.split('\n');
      const parsed = ChatEvent.parse(JSON.parse(data.replace('data: ', '')));
      expect(event).toBe(`event: ${parsed.type}`);
      return parsed;
    });
}

async function ask(
  content: string,
  {
    conversation,
    documentIds,
    target = app,
  }: { conversation?: string; documentIds?: string[]; target?: typeof app } = {},
) {
  const id = conversation ?? (await startConversation());
  const res = await as(user, target)
    .post(`/conversations/${id}/messages`)
    .send({ content, documentIds });
  expect(res.status).toBe(200);
  expect(res.headers['content-type']).toMatch(/^text\/event-stream/);
  const events = parseEvents(res.text);
  const done = events.find((event) => event.type === 'done');
  return { id, events, message: done?.message };
}

/** An app whose model gives this answer, and the prompts it was asked with. */
function answering(answer: FakeLlmOptions['answer'], limits?: Partial<Limits>) {
  const prompts: Prompt[] = [];
  const llm = fakeLlm({
    answer: (prompt) => {
      prompts.push(prompt);
      return answer?.(prompt);
    },
  });
  return { target: buildApp(llm, limits), prompts };
}

const RENT = 'The monthly rent is 1,250 dollars.';
const DEPOSIT = 'The security deposit equals two months of rent.';
const cite = (text: string, quote: string, source = 'S1') => ({
  text,
  citations: [{ source, quote }],
});

beforeAll(() => {
  // The first query of a new connection is slow enough to matter for the timing below.
  return db.withUser(randomUUID(), () => Promise.resolve());
});
beforeEach(async () => {
  user = await createUser();
});
afterAll(() => db.close());

describe('asking a question', () => {
  it('streams a verified answer and saves it with its citations', async () => {
    const { id: documentId, versionId } = await addVersion(user, 'Lease', [RENT, DEPOSIT]);
    const { id, events, message } = await ask('How large is the security deposit?');

    expect(events.map(({ type }) => type)).toEqual([
      'status',
      'status',
      'citations',
      'delta',
      'done',
    ]);
    expect(message).toMatchObject({ status: 'answered', content: `${DEPOSIT} [1]` });
    expect(message?.citations).toEqual([
      {
        position: 1,
        documentId,
        documentTitle: 'Lease',
        versionId,
        versionNo: 1,
        page: 2,
        quote: DEPOSIT,
        section: 'Terms',
        passage: DEPOSIT,
      },
    ]);
    const saved = await read(id);
    expect(saved.title).toBe('How large is the security deposit?');
    expect(saved.messages.map(({ role }) => role)).toEqual(['user', 'assistant']);
    expect(saved.messages[1]).toEqual(message);
  });

  it('leaves out sentences whose quote is not in the document', async () => {
    await addVersion(user, 'Lease', [RENT]);
    const { target } = answering(() => ({
      answerable: true,
      sentences: [
        cite('The rent is 1,250 dollars [S1].', 'monthly rent is 1,250 dollars'),
        cite('It rises every year.', 'the rent rises every year'),
        cite('Quoted from a source that does not exist.', 'monthly rent is 1,250', 'S7'),
        { text: 'No quote at all.', citations: [] },
        cite('- It is paid in dollars.', 'monthly rent is 1,250 dollars'),
      ],
    }));
    const { message } = await ask('What is the rent?', { target });
    expect(message?.content).toBe('The rent is 1,250 dollars. [1]\n- It is paid in dollars. [1]');
    expect(message?.citations).toHaveLength(1);
  });

  it('says that it found nothing when no quote is real, or the model says so', async () => {
    await addVersion(user, 'Lease', [RENT]);
    const fabricated = answering(() => ({
      answerable: true,
      sentences: [cite('Pets are allowed.', 'tenants may keep up to two pets')],
    }));
    const first = await ask('Is the rent affected by pets?', { target: fabricated.target });
    expect(first.message).toMatchObject({ status: 'abstained', content: NOT_FOUND });
    // What came closest is offered, but not as an answer.
    expect(first.message?.citations).toMatchObject([{ quote: RENT, page: 1, passage: RENT }]);

    const second = await ask('Is the rent affected by pets?', {
      target: answering(() => ({ answerable: false, sentences: [] })).target,
    });
    expect(second.message).toMatchObject({ status: 'abstained', content: NOT_FOUND });
  });

  it('leaves out sentences with a real quote but another number', async () => {
    await addVersion(user, 'Lease', [RENT]);
    const quote = 'monthly rent is 1,250 dollars';
    const { target } = answering(() => ({
      answerable: true,
      sentences: [cite('The rent is 1,500 dollars.', quote), cite('The rent is $1250.', quote)],
    }));
    const { message } = await ask('What is the monthly rent?', { target });
    expect(message?.content).toBe('The rent is $1250. [1]');

    const wrong = answering(() => ({
      answerable: true,
      sentences: [cite('The rent is 1,500 dollars.', quote)],
    }));
    const second = await ask('How much is the monthly rent?', { target: wrong.target });
    expect(second.message).toMatchObject({ status: 'abstained', content: NOT_FOUND });
  });

  it('leaves out the ids of sources, but not names that look like them', async () => {
    await addVersion(user, 'Lease', [RENT]);
    const reply = (text: string) =>
      answering(() => ({
        answerable: true,
        sentences: [cite(text, 'monthly rent is 1,250 dollars')],
      }));
    const plain = reply('The rent is 1,250 dollars S1.');
    const { message } = await ask('What is the monthly rent?', { target: plain.target });
    expect(message?.content).toBe('The rent is 1,250 dollars. [1]');

    const other = reply('The rent of room S2 is 1,250 dollars (S1).');
    const second = await ask('How much is the monthly rent?', { target: other.target });
    expect(second.message?.status).toBe('abstained');
  });

  it('extends a quote to its sentence if a number is missing from it', async () => {
    await addVersion(user, 'Fees', [
      'A hall costs 75 dollars, and a party 200 dollars. Water is 9.',
    ]);
    const reply = (text: string) =>
      answering(() => ({ answerable: true, sentences: [cite(text, 'and a party 200 dollars')] }));
    const right = reply('A hall costs $75 and a party $200.');
    const { message } = await ask('What does a party cost, in dollars?', { target: right.target });
    expect(message?.citations.map(({ quote }) => quote)).toEqual([
      'A hall costs 75 dollars, and a party 200 dollars.',
    ]);

    const wrong = reply('A party costs $200 and water $9.');
    const second = await ask('How many dollars does a party cost?', { target: wrong.target });
    expect(second.message?.status).toBe('abstained');
  });

  it('does not ask the model when no passage is relevant enough', async () => {
    await addVersion(user, 'Lease', [RENT, DEPOSIT, 'Pets.', 'Keys.']);
    const { target, prompts } = answering(() => null);
    const { message, events } = await ask('Who won the football match?', { target });
    expect(prompts).toEqual([]);
    expect(message).toMatchObject({ status: 'abstained', content: NOT_FOUND });
    expect(message?.citations).toHaveLength(3);
    expect(events.map(({ type }) => type)).toEqual(['status', 'citations', 'delta', 'done']);
  });

  it('may say what is missing, but only next to something proven and in a fixed form', async () => {
    await addVersion(user, 'Lease', [RENT]);
    const gap = 'The documents don’t say who pays for parking.';
    const uncited = (text: string) => ({ text, citations: [] });
    const sentences = [
      uncited(gap),
      cite('The rent is 1,250 dollars.', 'monthly rent is 1,250 dollars'),
      uncited('The documents don’t say it, but parking is free.'),
      uncited('The documents don’t say that parking costs 50 dollars.'),
      uncited('Parking is free.'),
    ];
    const partial = answering(() => ({ answerable: true, sentences }));
    const { message } = await ask('What are the monthly rent and parking?', {
      target: partial.target,
    });
    expect(message?.content).toBe(`The rent is 1,250 dollars. [1] ${gap}`);

    const older = 'The documents don’t say what the rent was in 2019.';
    const other = 'The documents don’t say what the rent was in 2018.';
    const years = answering(() => ({
      answerable: true,
      sentences: [sentences[1], uncited(older), uncited(other)],
    }));
    const third = await ask('What is the monthly rent, and what was it in 2019?', {
      target: years.target,
    });
    expect(third.message?.content).toBe(`The rent is 1,250 dollars. [1] ${older}`);

    const alone = answering(() => ({ answerable: true, sentences: [uncited(gap)] }));
    const second = await ask('Who pays the monthly parking?', { target: alone.target });
    expect(second.message).toMatchObject({ status: 'abstained', content: NOT_FOUND });
  });

  it('shows both sides when documents disagree', async () => {
    await addVersion(user, 'Lease', [RENT]);
    await addVersion(user, 'Addendum', ['The monthly rent is 1,300 dollars.']);
    const { target, prompts } = answering((prompt) => ({
      answerable: true,
      sentences: sourcesIn(prompt).map(({ id, text }) => cite(text, text, id)),
    }));
    const { message } = await ask('What is the monthly rent?', { target });
    expect(prompts[0]?.system).toContain("don't choose between them");
    expect(message?.content).toContain('1,250');
    expect(message?.content).toContain('1,300');
    expect(message?.citations.map(({ documentTitle }) => documentTitle).sort()).toEqual([
      'Addendum',
      'Lease',
    ]);
  });

  it('searches for a follow-up in full, and tells the model what it means', async () => {
    await addVersion(user, 'Lease', [RENT, DEPOSIT]);
    const prompts: Prompt[] = [];
    const llm = fakeLlm({
      json: { question: 'How large is the security deposit?' },
      answer: (prompt) => {
        prompts.push(prompt);
        const [first] = sourcesIn(prompt);
        return { answerable: true, sentences: [cite(first?.text ?? '', first?.text ?? '')] };
      },
    });
    const target = buildApp(llm);
    const { id: conversation } = await ask('What is the monthly rent?', { target });
    const { message } = await ask('And that other one?', { target, conversation });
    expect(message?.content).toBe(`${DEPOSIT} [1]`);
    expect(prompts.at(-1)?.user).toContain(
      '<full_question>\nHow large is the security deposit?\n</full_question>',
    );
    expect(prompts.at(-1)?.user).toContain('<question>\nAnd that other one?\n</question>');
  });

  it('explains that there is nothing to search, without asking the model', async () => {
    const { target, prompts } = answering(() => null);
    const { message, events } = await ask('What is the rent?', { target });
    expect(message).toMatchObject({ status: 'abstained', content: NOTHING_TO_SEARCH });
    expect(events.map(({ type }) => type)).toEqual(['delta', 'done']);
    expect(prompts).toEqual([]);
  });

  it('never uses documents of another user, even when asked for by id', async () => {
    const other = await createUser();
    const secret = await addVersion(other, 'Secret', ['The monthly rent of the palace is zero.']);
    await addVersion(user, 'Lease', [RENT]);
    const { target, prompts } = answering(() => ({ answerable: false, sentences: [] }));

    await ask('What is the monthly rent of the palace?', { target });
    expect(prompts).toHaveLength(1);
    for (const prompt of prompts) {
      expect(sourcesIn(prompt).map(({ text }) => text)).toEqual([RENT]);
      expect(prompt.user).not.toContain('is zero');
    }

    const { message } = await ask('The palace?', { target, documentIds: [secret.id] });
    expect(message?.content).toBe(NOTHING_TO_SEARCH);
    expect(prompts).toHaveLength(1);
  });

  it('searches only active versions and the chosen documents', async () => {
    const lease = await addVersion(user, 'Lease', ['The old monthly rent is 900 dollars.']);
    await addVersion(user, 'Lease', [RENT], lease.id);
    const garage = await addVersion(user, 'Garage', ['The garage has a monthly rent too.']);
    const { target, prompts } = answering(() => ({ answerable: false, sentences: [] }));
    const seen = () => sourcesIn(prompts.at(-1) as Prompt).map(({ text }) => text);

    await ask('What is the monthly rent?', { target });
    expect(seen().sort()).toEqual(['The garage has a monthly rent too.', RENT]);
    await ask('What is the monthly rent?', { target, documentIds: [garage.id] });
    expect(seen()).toEqual(['The garage has a monthly rent too.']);
  });

  it('finds passages by their words when embedding and reranking are unavailable', async () => {
    const passages = Array.from({ length: 12 }, (_, i) => `Filler about rent, number ${i}.`);
    await addVersion(user, 'Lease', [...passages, 'A lost key costs 35 dollars to replace.']);
    const busy = () => Promise.reject(new Error('busy'));
    const target = buildApp(
      fakeLlm(),
      {},
      {
        ...fakeAi,
        embedder: { ...fakeEmbedder, embedQuery: busy },
        reranker: { rerank: busy },
      },
    );
    const { message } = await ask('How much does a lost key cost?', { target });
    expect(message?.content).toMatch(/35 dollars/);
  });

  it('gives the model the last three turns, without citation numbers', async () => {
    await addVersion(user, 'Lease', [RENT]);
    const { target, prompts } = answering(() => ({
      answerable: true,
      sentences: [cite('The rent is 1,250 dollars.', 'monthly rent is 1,250 dollars')],
    }));
    const conversation = await startConversation();
    for (const n of [1, 2, 3, 4, 5]) await ask(`Rent question ${n}?`, { target, conversation });
    const prompt = prompts.at(-1)?.user ?? '';
    expect(prompt.match(/User: Rent question \d/g)).toEqual(
      [2, 3, 4].map((n) => `User: Rent question ${n}`),
    );
    expect(prompt).toContain('Answer: The rent is 1,250 dollars.\n');
  });

  it('reports a failure and keeps the question', async () => {
    await addVersion(user, 'Lease', [RENT]);
    const target = buildApp({
      ...fakeLlm(),
      // eslint-disable-next-line require-yield
      async *streamText() {
        throw new Error('secret detail');
      },
    });
    const { id, events } = await ask('What is the rent?', { target });
    expect(events.at(-1)).toEqual({
      type: 'error',
      message: 'Something went wrong. Try asking again.',
    });
    const { messages } = await read(id);
    expect(messages.map(({ content, status }) => [content, status])).toEqual([
      ['What is the rent?', null],
      ['', 'error'],
    ]);
  });

  describe('when the model finds no answer', () => {
    const notFound = { answerable: false, sentences: [] };

    it('asks a yes or no question once more if the passages fit the question well', async () => {
      await addVersion(user, 'Lease', [RENT]);
      const llm = answering((prompt) =>
        prompt.user.includes('A first look') ? quoteBestSentence(prompt) : notFound,
      );
      const { events } = await ask('Is the monthly rent 1,250 dollars?', { target: llm.target });
      expect(events.at(-1)).toMatchObject({ type: 'done', message: { status: 'answered' } });
      expect(llm.prompts).toHaveLength(2);
    });

    it('believes it the second time', async () => {
      await addVersion(user, 'Lease', [RENT]);
      const llm = answering(() => notFound);
      const { events } = await ask('Is the monthly rent 1,250 dollars?', { target: llm.target });
      expect(events.at(-1)).toMatchObject({ type: 'done', message: { status: 'abstained' } });
      expect(llm.prompts).toHaveLength(2);
    });

    it('believes it at once for other questions', async () => {
      await addVersion(user, 'Lease', [RENT]);
      const llm = answering(() => notFound);
      const { events } = await ask('What is the monthly rent?', { target: llm.target });
      expect(events.at(-1)).toMatchObject({ type: 'done', message: { status: 'abstained' } });
      expect(llm.prompts).toHaveLength(1);
    });

    it('still checks what it says then', async () => {
      await addVersion(user, 'Lease', [RENT]);
      const llm = answering((prompt) => {
        if (!prompt.user.includes('A first look')) return notFound;
        const citations = [{ source: 'S1', quote: 'The monthly rent is 1,250 dollars.' }];
        return { answerable: true, sentences: [{ text: 'The rent is 900 dollars.', citations }] };
      });
      const { events } = await ask('Is the monthly rent 1,250 dollars?', { target: llm.target });
      expect(events.at(-1)).toMatchObject({ type: 'done', message: { status: 'abstained' } });
    });
  });

  it('says that the AI service is busy until the answer comes', async () => {
    await addVersion(user, 'Lease', [RENT]);
    const llm = fakeLlm();
    const target = buildApp({
      ...llm,
      async *streamText(prompt, options) {
        options?.onBusy?.();
        options?.onBusy?.();
        yield* llm.streamText(prompt, options);
      },
    });
    const { events } = await ask('What is the monthly rent?', { target });
    expect(events.flatMap((event) => (event.type === 'status' ? event.step : []))).toEqual([
      'searching',
      'answering',
      'busy',
      'answering',
    ]);
    expect(events.at(-1)?.type).toBe('done');
  });

  it('says when to ask again once the daily quota is used up, and replaces that attempt', async () => {
    await addVersion(user, 'Lease', [RENT]);
    const resetsAt = new Date(Date.now() + 60_000);
    const usedUp = buildApp({
      ...fakeLlm(),
      // eslint-disable-next-line require-yield
      async *streamText() {
        throw new QuotaExhausted(resetsAt);
      },
    });
    const question = 'What is the monthly rent?';
    const { id, events } = await ask(question, { target: usedUp });
    expect(events.at(-1)?.type).toBe('error');
    await ask(question, { target: usedUp, conversation: id });
    expect((await read(id)).messages).toMatchObject([
      { role: 'user', content: question, retryAt: null },
      { status: 'error', content: '', retryAt: resetsAt.toISOString() },
    ]);

    await ask(question, { conversation: id });
    expect((await read(id)).messages).toMatchObject([
      { role: 'user', content: question },
      { status: 'answered', retryAt: null },
    ]);
  });

  describe('asked again', () => {
    const question = 'What is the monthly rent?';
    const count = () => {
      const llm = answering((prompt) => quoteBestSentence(prompt));
      return { ...llm, requests: () => llm.prompts.length };
    };

    it('reuses the answer with its sources, in any conversation', async () => {
      const lease = await addVersion(user, 'Lease', [RENT, DEPOSIT]);
      const { target, requests } = count();
      const first = await ask(question, { target });
      const second = await ask('  what is the MONTHLY rent? ', { target });
      const third = await ask(question, { target, conversation: first.id });
      const scoped = await ask(question, { target, documentIds: [lease.id] });
      expect(requests()).toBe(1);
      for (const { message, events } of [second, third, scoped]) {
        expect(message?.status).toBe('answered');
        expect(message?.content).toBe(first.message?.content);
        expect(message?.citations).toEqual(first.message?.citations);
        expect(events.map(({ type }) => type)).toEqual(['citations', 'delta', 'done']);
      }
    });

    it('answers anew when the documents or the scope are different', async () => {
      const lease = await addVersion(user, 'Lease', [RENT]);
      const { target, requests } = count();
      await ask(question, { target });
      const other = await addVersion(user, 'Addendum', ['The monthly rent rises every year.']);
      await ask(question, { target });
      expect(requests()).toBe(2);
      await ask(question, { target, documentIds: [other.id] });
      expect(requests()).toBe(3);
      await addVersion(user, 'Lease', ['The monthly rent is 1,300 dollars.'], lease.id);
      const { message } = await ask(question, { target, documentIds: [lease.id] });
      expect(requests()).toBe(4);
      expect(message?.content).toContain('1,300');
    });

    it('answers a follow-up anew, because it means something else', async () => {
      await addVersion(user, 'Lease', [RENT, DEPOSIT]);
      const { target, requests } = count();
      const { id } = await ask(question, { target });
      await ask('How large is it, the security deposit?', { target, conversation: id });
      const { id: other } = await ask('How large is the security deposit?', { target });
      await ask('How large is it, the security deposit?', { target, conversation: other });
      expect(requests()).toBe(4);
    });

    it('never reuses the answer of another user', async () => {
      await addVersion(user, 'Lease', [RENT]);
      const { target, requests } = count();
      await ask(question, { target });
      user = await createUser();
      expect((await ask(question, { target })).message?.content).toBe(NOTHING_TO_SEARCH);
      expect(requests()).toBe(1);
    });
  });

  it('logs neither questions nor answers nor passages, also when something fails', async () => {
    let logs = '';
    const log = createLogger('trace', { write: (line) => void (logs += line) });
    await addVersion(user, 'Lease', [RENT]);
    await ask('What is the monthly rent?', { target: buildApp(fakeLlm(), {}, fakeAi, log) });
    const failing = buildApp(
      {
        ...fakeLlm(),
        // eslint-disable-next-line require-yield
        async *streamText() {
          throw new Error('no luck');
        },
      },
      {},
      fakeAi,
      log,
    );
    await ask('How much is the monthly rent?', { target: failing });
    expect(logs).toContain('no luck');
    expect(logs).not.toMatch(/monthly|1,250|Lease/);
  });

  it('stops when the client goes away and keeps what was written', async () => {
    await addVersion(user, 'Lease', [RENT]);
    const slow = buildApp(fakeLlm({ delayMs: 5 }));
    const server: Server = slow.listen(0);
    await once(server, 'listening');
    const { port } = server.address() as AddressInfo;
    const id = await startConversation();
    const abort = new AbortController();
    const res = await fetch(`http://localhost:${port}/conversations/${id}/messages`, {
      method: 'POST',
      headers: { Origin: WEB_ORIGIN, Cookie: user.cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: 'Tell me everything about the monthly rent' }),
      signal: abort.signal,
    });
    const reader = res.body?.pipeThrough(new TextDecoderStream()).getReader();
    let received = '';
    while (!received.includes('event: delta')) received += (await reader?.read())?.value ?? '';
    abort.abort();

    const answer = await vi.waitFor(async () => {
      const message = (await read(id)).messages[1];
      expect(message).toBeDefined();
      return message;
    });
    expect(answer?.status).toBe('interrupted');
    expect(answer?.content).toMatch(/^The monthly rent is 1,250 dollars\. \[1\]/);
    // The whole answer would have repeated it 100 times.
    expect(answer?.content.split(RENT).length).toBeLessThan(100);
    server.close();
  });

  it('keeps the quote but not the passage once a new version replaces it', async () => {
    const { id: documentId } = await addVersion(user, 'Lease', [RENT]);
    const { id } = await ask('What is the monthly rent?');
    await db.withUser(user.id, (tx) =>
      tx.delete(schema.chunks).where(eq(schema.chunks.documentId, documentId)),
    );
    const citation = async () => (await read(id)).messages[1]?.citations[0];
    expect(await citation()).toMatchObject({ passage: null, quote: RENT, page: 1 });

    await db.withUser(user.id, (tx) => deleteDocument(tx, unusedQueue, documentId));
    expect(await citation()).toMatchObject({
      documentId: null,
      quote: null,
      documentTitle: null,
    });
  });

  it('refuses empty and very long questions, and too many of them', async () => {
    const id = await startConversation();
    const post = (content: string, target = app) =>
      as(user, target).post(`/conversations/${id}/messages`).send({ content });
    expect((await post('  ')).status).toBe(400);
    expect((await post('a'.repeat(2001))).status).toBe(400);

    const limited = buildApp(fakeLlm(), { questionsPerDay: 1 });
    expect((await post('One?', limited)).status).toBe(200);
    const res = await post('Two?', limited);
    expect(res.status).toBe(429);
    expect(ApiError.parse(res.body).error.message).toMatch(/up to 1 questions a day/);
  });
});

describe('conversations', () => {
  it('can be listed, renamed and deleted', async () => {
    const first = await startConversation();
    const second = await startConversation();
    const list = async () =>
      ConversationList.parse((await as(user).get('/conversations')).body).conversations;
    expect((await list()).map(({ id }) => id)).toEqual([second, first]);

    const renamed = await as(user).patch(`/conversations/${first}`).send({ title: ' My lease ' });
    expect(renamed.status).toBe(200);
    expect((await list()).map(({ title }) => title)).toEqual(['New conversation', 'My lease']);
    expect((await as(user).patch(`/conversations/${first}`).send({ title: '' })).status).toBe(400);

    expect((await as(user).delete(`/conversations/${second}`)).status).toBe(204);
    expect((await list()).map(({ id }) => id)).toEqual([first]);
  });

  it('are only visible to their owner', async () => {
    const id = await startConversation();
    const other = as(await createUser());
    const responses = [
      await other.get(`/conversations/${id}`),
      await other.patch(`/conversations/${id}`).send({ title: 'Mine' }),
      await other.delete(`/conversations/${id}`),
      await other.post(`/conversations/${id}/messages`).send({ content: 'Hello?' }),
    ];
    expect(responses.map(({ status }) => status)).toEqual([404, 404, 404, 404]);
    expect((await other.get('/conversations')).body).toEqual({ conversations: [] });
    expect((await request(app).get(`/conversations/${id}`)).status).toBe(401);
  });
});
