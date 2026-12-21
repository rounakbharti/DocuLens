import { and, eq, ne } from 'drizzle-orm';
import type { Embedder, Llm } from '../ai/types.js';
import type { Database, Tx } from '../db/client.js';
import { chunks, documents, documentVersions, fileBlobs } from '../db/schema.js';
import type { Logger } from '../lib/logger.js';
import { chunkDocument } from './chunker.js';
import { extractText } from './extract/index.js';
import type { IngestJob } from './queue.js';
import { summarise, type Summary } from './summary.js';
import { UnprocessableFile } from './unprocessable-file.js';

export interface IngestDeps {
  db: Database;
  embedder: Embedder;
  llm: Llm;
  logger: Logger;
  maxCharacters: number;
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

async function run(deps: IngestDeps, { userId, versionId }: IngestJob, signal: AbortSignal) {
  const { db, embedder, llm, logger } = deps;
  const startedAt = Date.now();
  const setProgress = (progress: number) =>
    db.withUser(userId, (tx) => updateVersion(tx, versionId, { progress }));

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
    if (row.status !== 'ready') {
      await updateVersion(tx, versionId, { status: 'processing', progress: 10, error: null });
    }
    return row;
  });
  // The job finished before, but the queue didn't get to hear about it.
  if (version.status === 'ready') return;

  const pages = await extractText(version.mime, version.data, signal);
  const characters = pages.reduce((sum, page) => sum + page.text.length, 0);
  if (characters > deps.maxCharacters) {
    throw new UnprocessableFile('This document has too much text. Split it into smaller files.');
  }
  await setProgress(40);

  const passages = chunkDocument(pages).map((chunk) => ({
    ...chunk,
    contextHeader: [version.title, chunk.sectionPath].filter(Boolean).join(' > '),
  }));
  await setProgress(45);

  const embeddings = await embedder.embedDocuments(
    passages.map(({ contextHeader, text }) => `${contextHeader}\n\n${text}`),
    {
      signal,
      onProgress: (done) => setProgress(50 + Math.floor((done / passages.length) * 40)),
    },
  );

  let summary: Summary | undefined;
  try {
    const text = pages.map((page) => page.text).join('\n\n');
    summary = await summarise(llm, version.title, text, { signal });
  } catch (err) {
    signal.throwIfAborted();
    // Worth having, but the document can be searched without it.
    logger.warn({ err, versionId }, 'could not summarise the document');
  }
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
  await db.withUser(userId, (tx) => activate(tx, version.documentId, versionId, rows, summary));

  logger.info(
    {
      versionId,
      pages: pages.length,
      complexPages: pages.filter((page) => page.complex).length,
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
  summary: Summary | undefined,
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
    ...summary,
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
  await tx
    .update(documents)
    .set({ activeVersionId: versionId })
    .where(eq(documents.id, documentId));
}
