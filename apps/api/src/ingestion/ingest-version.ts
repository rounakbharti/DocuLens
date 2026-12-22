import { and, eq, ne, sql } from 'drizzle-orm';
import type { Embedder, Llm } from '../ai/types.js';
import type { Database, Tx } from '../db/client.js';
import { chunks, citations, documents, documentVersions, fileBlobs } from '../db/schema.js';
import type { Logger } from '../lib/logger.js';
import { chunkDocument } from './chunker.js';
import { joinContinuedTables } from './extract/continued-tables.js';
import { extractText, type ExtractedPage } from './extract/index.js';
import { readVisually } from './extract/read-visually.js';
import type { IngestJob, IngestQueue } from './queue.js';
import { summarise, type Summary } from './summary.js';
import { UnprocessableFile } from './unprocessable-file.js';

export interface IngestDeps {
  db: Database;
  embedder: Embedder;
  llm: Llm;
  logger: Logger;
  maxCharacters: number;
  /** How many pages of a document may be read visually, which takes a request for every few. */
  maxVisualPages: number;
}

/** The document was deleted while it was being processed. */
class VersionGone extends Error {}

type VersionChanges = Partial<typeof documentVersions.$inferInsert>;

async function updateVersion(tx: Tx, versionId: string, changes: VersionChanges): Promise<void> {
  const { rowCount } = await tx
    .update(documentVersions)
    .set(changes)
    .where(eq(documentVersions.id, versionId));
  if (!rowCount) throw new VersionGone();
}

export async function markFailed(
  db: Database,
  { userId, versionId }: IngestJob,
  error: string,
): Promise<void> {
  await db.withUser(userId, (tx) =>
    tx
      .update(documentVersions)
      .set({ status: 'failed', error })
      .where(and(eq(documentVersions.id, versionId), ne(documentVersions.status, 'ready'))),
  );
}

/** Gives the new quota a moment to arrive, and questions a head start. */
const POSTPONE_MARGIN_MS = 60_000;

/** Queues the job once more for when there is a new daily quota. */
export async function postpone(
  { db, logger }: IngestDeps,
  queue: Pick<IngestQueue, 'enqueue'>,
  job: IngestJob,
  resetsAt: Date,
): Promise<void> {
  const startAfter = new Date(resetsAt.getTime() + POSTPONE_MARGIN_MS);
  await db.withUser(job.userId, async (tx) => {
    // Locks the version, so that it is either still there with its new job or gone without one.
    const [version] = await tx
      .select({ id: documentVersions.id })
      .from(documentVersions)
      .where(eq(documentVersions.id, job.versionId))
      .for('update');
    if (!version) return;
    // To the user, a version that is processed again stays ready.
    if (!job.reindex) {
      await updateVersion(tx, job.versionId, {
        status: 'queued',
        progress: 0,
        waitingUntil: startAfter,
      });
    }
    await queue.enqueue(tx, job, startAfter);
  });
  logger.info({ versionId: job.versionId, startAfter }, 'waiting for a new ai quota');
}

/**
 * Makes a version searchable: extracts its text, splits it into chunks, embeds them and swaps them
 * in for the previous version's. Nothing is visible to searches until the last step, so running it
 * again after a failure is safe, and the previous version stays in use until then.
 */
export async function ingestVersion(
  deps: IngestDeps,
  job: IngestJob,
  signal: AbortSignal,
): Promise<void> {
  try {
    await run(deps, job, signal);
  } catch (err) {
    if (err instanceof VersionGone) return;
    if (!(err instanceof UnprocessableFile)) throw err;
    await markFailed(deps.db, job, err.message);
  }
}

/** The first sentence, to tell passages of different documents apart when they are embedded. */
const firstSentence = (text: string) => /^[^]{20,300}?[.!?](?=\s|$)/.exec(text)?.[0];

async function run(
  deps: IngestDeps,
  { userId, versionId, reindex = false }: IngestJob,
  signal: AbortSignal,
) {
  const { db, embedder, llm, logger } = deps;
  const startedAt = Date.now();
  const setProgress = async (progress: number) => {
    // To the user, a version that is processed again stays ready.
    if (!reindex) await db.withUser(userId, (tx) => updateVersion(tx, versionId, { progress }));
  };
  const checkLength = (pages: ExtractedPage[]) => {
    if (pages.reduce((sum, page) => sum + page.text.length, 0) > deps.maxCharacters) {
      throw new UnprocessableFile('This document has too much text. Split it into smaller files.');
    }
  };

  const version = await db.withUser(userId, async (tx) => {
    const [row] = await tx
      .select({
        documentId: documents.id,
        title: documents.title,
        mime: documentVersions.mime,
        status: documentVersions.status,
        data: fileBlobs.data,
      })
      .from(documentVersions)
      .innerJoin(documents, eq(documents.id, documentVersions.documentId))
      .innerJoin(fileBlobs, eq(fileBlobs.versionId, documentVersions.id))
      .where(eq(documentVersions.id, versionId));
    if (!row) throw new VersionGone();
    if (row.status !== 'ready' && !reindex) {
      await updateVersion(tx, versionId, {
        status: 'processing',
        progress: 10,
        error: null,
        waitingUntil: null,
      });
    }
    return row;
  });
  // The job finished before, but the queue didn't get to hear about it.
  if ((version.status === 'ready') !== reindex) return;

  const extracted = await extractText(version.mime, version.data, signal);
  checkLength(extracted);
  const reading = await readVisually(deps, version.data, extracted, {
    maxPages: deps.maxVisualPages,
    signal,
    onProgress: (done, total) => setProgress(10 + Math.floor((done / total) * 25)),
  });
  // The passages there are now are probably better, so leave them until all pages can be read.
  if (reindex && reading.incomplete) throw new Error('Some pages could not be read for now');
  const pages = joinContinuedTables(reading.pages);
  checkLength(pages);
  if (pages.every(({ text }) => text === '')) {
    throw new UnprocessableFile('This PDF has no text that could be read.');
  }
  await setProgress(40);

  let summary: Summary | undefined;
  try {
    const text = pages.map((page) => page.text).join('\n\n');
    summary = await summarise(llm, version.title, text, { signal });
  } catch (err) {
    signal.throwIfAborted();
    // Worth having, but the document can be searched without it.
    logger.warn({ err, versionId }, 'could not summarise the document');
  }

  const passages = chunkDocument(pages).map((chunk) => ({
    ...chunk,
    contextHeader: [version.title, chunk.sectionPath].filter(Boolean).join(' > '),
  }));
  await setProgress(50);

  // Only for the embedding. In the search by words, every passage would match the summary.
  const about = summary && firstSentence(summary.summary);
  const embeddings = await embedder.embedDocuments(
    passages.map(({ contextHeader, text }) =>
      [about ? `${contextHeader} — ${about}` : contextHeader, text].join('\n\n'),
    ),
    {
      signal,
      onProgress: (done) => setProgress(50 + Math.floor((done / passages.length) * 40)),
    },
  );

  await setProgress(95);

  signal.throwIfAborted();
  const rows = passages.map((passage, ordinal) => ({
    ...passage,
    ordinal,
    versionId,
    documentId: version.documentId,
    userId,
    embedding: embeddings[ordinal],
  }));
  await db.withUser(userId, (tx) =>
    activate(tx, version.documentId, versionId, rows, { ...summary, notes: reading.notes }),
  );

  logger.info(
    {
      versionId,
      pages: pages.length,
      complexPages: pages.filter((page) => page.complex).length,
      visualRequests: reading.requests,
      chunks: rows.length,
      tokens: rows.reduce((sum, row) => sum + row.tokenCount, 0),
      ms: Date.now() - startedAt,
    },
    'document processed',
  );
}

const INSERT_ROWS = 200;

async function activate(
  tx: Tx,
  documentId: string,
  versionId: string,
  rows: (typeof chunks.$inferInsert)[],
  results: VersionChanges,
): Promise<void> {
  // Versions of a document that finish together take turns here.
  const [document] = await tx
    .select({ activeVersionId: documents.activeVersionId })
    .from(documents)
    .where(eq(documents.id, documentId))
    .for('no key update');
  if (!document) throw new VersionGone();
  await updateVersion(tx, versionId, {
    status: 'ready',
    progress: 100,
    error: null,
    ...results,
  });

  const versionNumbers = new Map(
    (
      await tx
        .select({ id: documentVersions.id, versionNo: documentVersions.versionNo })
        .from(documentVersions)
        .where(eq(documentVersions.documentId, documentId))
    ).map((row) => [row.id, row.versionNo]),
  );
  const activeNo = versionNumbers.get(document.activeVersionId ?? '') ?? 0;
  // A slow or retried older version must not replace a newer one.
  if (activeNo > (versionNumbers.get(versionId) ?? 0)) return;

  await tx.delete(chunks).where(eq(chunks.documentId, documentId));
  for (let i = 0; i < rows.length; i += INSERT_ROWS) {
    await tx.insert(chunks).values(rows.slice(i, i + INSERT_ROWS));
  }
  // When a version is processed again, answers that quote it are linked to the new passages.
  const quoteStart = sql`split_part(${citations.citedText}, ' … ', 1)`;
  await tx
    .update(citations)
    .set({
      chunkId: sql`(select c.id from chunks c where c.version_id = ${versionId}
        and strpos(c.text, ${quoteStart}) > 0 order by c.ordinal limit 1)`,
    })
    .where(and(eq(citations.versionId, versionId), ne(citations.citedText, '')));
  await tx
    .update(documents)
    .set({ activeVersionId: versionId })
    .where(eq(documents.id, documentId));
}
