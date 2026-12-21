import { randomUUID } from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import pg from 'pg';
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
import { defaultLimits } from '../../src/config/limits.js';
import {
  chunks,
  citations,
  conversations,
  documents,
  messages,
  users,
} from '../../src/db/schema.js';
import {
  deleteDocument,
  getDocument,
  retryVersion,
  saveUpload,
} from '../../src/documents/store.js';
import { inspectFile } from '../../src/documents/inspect-file.js';
import type { IngestDeps } from '../../src/ingestion/ingest-version.js';
import { queueReindex } from '../../src/ingestion/reindex.js';
import { startIngestQueue, type IngestQueue } from '../../src/ingestion/queue.js';
import { createIngestWorker } from '../../src/ingestion/worker.js';
import { createLogger } from '../../src/lib/logger.js';
import { fakeEmbedder, fakeLlm, fakeSummary } from '../fixtures/ai.js';
import { makePdf, makeScan } from '../fixtures/files.js';
import { connect } from './helpers.js';

const logger = createLogger('silent');
const db = connect();
const admin = new pg.Client({ connectionString: inject('adminUrl') });
let queue: IngestQueue;
let userId: string;

beforeAll(() => admin.connect());
beforeEach(async () => {
  // Jobs of the other tests would be processed here as well.
  await admin.query(`delete from pgboss.job`).catch(() => {});
  queue = await startIngestQueue(inject('appUrl'), logger, { retryDelay: 1 });
  userId = randomUUID();
  await db.withUser(userId, (tx) =>
    tx.insert(users).values({ id: userId, email: `${userId}@example.com`, passwordHash: 'x' }),
  );
});
afterEach(() => queue.stop());
afterAll(async () => {
  await admin.end();
  await db.close();
});

const work = (overrides: Partial<IngestDeps> = {}) =>
  queue.process(
    createIngestWorker({
      db,
      embedder: fakeEmbedder,
      llm: fakeLlm(),
      logger,
      maxCharacters: 10_000,
      maxVisualPages: 60,
      ...overrides,
    }),
  );

async function upload(filename: string, data: Buffer | string, documentId?: string) {
  const bytes = Buffer.from(data);
  const file = await inspectFile(filename, bytes, 500);
  return db.withUser(userId, (tx) =>
    saveUpload(tx, queue, defaultLimits, {
      userId,
      filename,
      data: bytes,
      file,
      documentId,
      asNew: true,
    }),
  );
}

const read = (id: string) => db.withUser(userId, (tx) => getDocument(tx, id));
const chunksOf = (id: string) =>
  db.withUser(userId, (tx) =>
    tx.select().from(chunks).where(eq(chunks.documentId, id)).orderBy(asc(chunks.ordinal)),
  );
const settled = (id: string, status: 'ready' | 'failed') =>
  vi.waitFor(
    async () => {
      const document = await read(id);
      expect(document.latestVersion.status).toBe(status);
      return document;
    },
    { timeout: 25_000, interval: 100 },
  );

const failing = (error = 'words from the document'): Embedder => ({
  ...fakeEmbedder,
  embedDocuments: () => Promise.reject(new Error(error)),
});

describe('processing a document', { timeout: 30_000 }, () => {
  it('stores searchable chunks with their pages, including for jobs queued earlier', async () => {
    const page = Array.from({ length: 45 }, (_, i) => ({
      text: 'The tenant pays the agreed amount on time.',
      x: 72,
      y: 100 + i * 14,
    }));
    const pdf = makePdf([[{ text: 'Rent', x: 72, y: 60, size: 24 }, ...page], page]);
    const { id } = await upload('Lease.pdf', pdf);
    await work();
    const document = await settled(id, 'ready');

    expect(document.activeVersion).toMatchObject({ versionNo: 1, progress: 100, error: null });
    expect(document).toMatchObject({
      chunkCount: 2,
      summary: fakeSummary.summary,
      keyTopics: fakeSummary.keyTopics,
    });
    const rows = await chunksOf(id);
    expect(rows.map(({ pageStart, pageEnd }) => [pageStart, pageEnd])).toEqual([
      [1, 1],
      // Starts with the end of the first chunk.
      [1, 2],
    ]);
    expect(rows[0]).toMatchObject({ sectionPath: 'Rent', contextHeader: 'Lease > Rent' });
    expect(rows[0]?.embedding).toHaveLength(fakeEmbedder.dimensions);
  });

  it('replaces the chunks of the previous version only when the new one is ready', async () => {
    const { id } = await upload('a.txt', 'The first version.');
    const other = await upload('b.txt', 'Another document.');
    await work();
    await settled(id, 'ready');
    await settled(other.id, 'ready');

    await upload('a.txt', 'The second version.', id);
    const document = await settled(id, 'ready');
    expect(document.activeVersion?.versionNo).toBe(2);
    expect(document.versions).toHaveLength(2);
    expect((await chunksOf(id)).map(({ text }) => text)).toEqual(['The second version.']);
    expect(await chunksOf(other.id)).toHaveLength(1);
  });

  it('keeps the previous version when the new one cannot be read', async () => {
    const { id } = await upload('a.txt', 'The first version.');
    await work();
    await settled(id, 'ready');

    await upload('a.txt', 'far too long '.repeat(1_000), id);
    const document = await settled(id, 'failed');
    expect(document.latestVersion.error).toMatch(/too much text/);
    expect(document.activeVersion?.versionNo).toBe(1);
    expect((await chunksOf(id)).map(({ text }) => text)).toEqual(['The first version.']);
  });

  it('tries again after an error', async () => {
    let calls = 0;
    const { id } = await upload('a.txt', 'Some text.');
    await work({
      embedder: {
        ...fakeEmbedder,
        embedDocuments: (...args) =>
          calls++ ? fakeEmbedder.embedDocuments(...args) : Promise.reject(new Error('busy')),
      },
    });
    await settled(id, 'ready');
    expect(calls).toBe(2);
  });

  it('gives up in the end without leaking content into the queue, and can be retried', async () => {
    const { id, latestVersion } = await upload('a.txt', 'Some text.');
    await work({ embedder: failing() });
    const document = await settled(id, 'failed');
    expect(document.latestVersion.error).toMatch(/Something went wrong/);

    const { rows } = await admin.query<{ job: string }>(`select j::text as job from pgboss.job j`);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.some(({ job }) => job.includes('words from the document'))).toBe(false);

    await queue.stop();
    queue = await startIngestQueue(inject('appUrl'), logger);
    const again = () =>
      db.withUser(userId, (tx) => retryVersion(tx, queue, userId, id, latestVersion.id));
    expect((await again()).latestVersion).toMatchObject({ status: 'queued', error: null });
    await expect(again()).rejects.toMatchObject({ code: 'not_failed' });
    await work();
    await settled(id, 'ready');
  });

  it('is ready without a summary when that fails', async () => {
    const { id } = await upload('a.txt', 'Some text.');
    await work({ llm: fakeLlm({ json: { nonsense: true } }) });
    expect(await settled(id, 'ready')).toMatchObject({ chunkCount: 1, summary: null });
  });

  it('reads scanned pages visually and turns their tables into table chunks', async () => {
    const { id } = await upload('Fees.pdf', await makeScan(['scan', 'empty', 'scan']));
    await work({
      llm: fakeLlm({
        readPage: (page) =>
          page === 1
            ? '# Fees\n\nTable 1: Services\n\n| Item | Fee |\n| --- | --- |\n| Lost key | 35 |'
            : '| Parking | 120 |\n| --- | --- |\n| Storage | 45 |',
      }),
    });
    const document = await settled(id, 'ready');
    expect(document.notes).toEqual([
      'Pages 1, 3: read from an image. Check important details in the original.',
    ]);
    const tables = (await chunksOf(id)).filter(({ kind }) => kind === 'table');
    expect(tables).toMatchObject([
      { pageStart: 1, sectionPath: 'Fees > Table 1: Services' },
      { pageStart: 3, sectionPath: 'Fees' },
    ]);
  });

  it('says so when a scan cannot be read', async () => {
    const { id } = await upload('Scan.pdf', await makeScan(['scan']));
    await work({ llm: fakeLlm({ readPage: () => '' }) });
    expect((await settled(id, 'failed')).latestVersion.error).toMatch(/no text that could be read/);
  });

  it('can process a document again while it stays in use, and keeps citations linked', async () => {
    const { id, latestVersion } = await upload(
      'a.txt',
      'The rent is 900 dollars. It is due monthly.',
    );
    let embedded = 0;
    const statuses: string[] = [];
    await work({
      embedder: {
        ...fakeEmbedder,
        async embedDocuments(texts, options) {
          embedded++;
          statuses.push((await read(id)).latestVersion.status);
          return fakeEmbedder.embedDocuments(texts, options);
        },
      },
    });
    await settled(id, 'ready');
    const [before] = await chunksOf(id);
    const messageId = randomUUID();
    await db.withUser(userId, async (tx) => {
      const conversationId = randomUUID();
      await tx.insert(conversations).values({ id: conversationId, userId, title: 'Rent' });
      await tx
        .insert(messages)
        .values({ id: messageId, conversationId, userId, role: 'assistant', content: '900' });
      await tx.insert(citations).values({
        messageId,
        userId,
        chunkId: before?.id,
        documentId: id,
        versionId: latestVersion.id,
        citedText: 'The rent is … due monthly',
        documentTitle: 'a',
      });
    });

    const other = await queueReindex({ admin, db, queue }, 'nobody@example.com');
    expect(other).toBe(0);
    expect(await queueReindex({ admin, db, queue }, `${userId}@EXAMPLE.com`)).toBe(1);
    const after = await vi.waitFor(
      async () => {
        const [chunk] = await chunksOf(id);
        expect(chunk?.id).not.toBe(before?.id);
        return chunk;
      },
      { timeout: 10_000 },
    );
    expect(embedded).toBe(2);
    expect(statuses).toEqual(['processing', 'ready']);
    const [citation] = await db.withUser(userId, (tx) => tx.select().from(citations));
    expect(citation?.chunkId).toBe(after?.id);
  });

  it('stops quietly when the document is deleted halfway', async () => {
    const { id } = await upload('a.txt', 'Some text.');
    const ingest = vi.fn(
      createIngestWorker({
        db,
        embedder: {
          ...fakeEmbedder,
          async embedDocuments(...args) {
            await db.withUser(userId, (tx) => deleteDocument(tx, queue, id));
            return fakeEmbedder.embedDocuments(...args);
          },
        },
        llm: fakeLlm(),
        logger,
        maxCharacters: 10_000,
        maxVisualPages: 60,
      }).ingest,
    );
    await queue.process({ ingest, giveUp: () => Promise.reject(new Error('not expected')) });
    await vi.waitFor(() => expect(ingest).toHaveBeenCalledOnce(), { timeout: 10_000 });
    await expect(ingest.mock.results[0]?.value).resolves.toBeUndefined();
    expect(await db.withUser(userId, (tx) => tx.select().from(documents))).toEqual([]);
    expect(await chunksOf(id)).toEqual([]);
  });

  it('does not let an older version replace a newer one', async () => {
    const { id, latestVersion } = await upload('a.txt', 'The first version.');
    await upload('a.txt', 'The second version.', id);
    let release = () => {};
    const newerIsReady = new Promise<void>((resolve) => (release = resolve));
    await work({
      embedder: {
        ...fakeEmbedder,
        async embedDocuments(texts, options) {
          if (texts[0]?.includes('first')) await newerIsReady;
          return fakeEmbedder.embedDocuments(texts, options);
        },
      },
    });
    await settled(id, 'ready');
    release();
    await vi.waitFor(async () => {
      const { versions } = await read(id);
      expect(versions.find((version) => version.id === latestVersion.id)?.status).toBe('ready');
    });
    expect((await read(id)).activeVersion?.versionNo).toBe(2);
    expect((await chunksOf(id)).map(({ text }) => text)).toEqual(['The second version.']);
  });
});
