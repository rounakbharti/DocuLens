import { createHash } from 'node:crypto';
import type { DocumentDetail, DocumentSummary, DocumentVersion } from '@doculens/shared';
import { and, count, desc, eq, getTableColumns, inArray, max, ne, or, sql, sum } from 'drizzle-orm';
import type { Limits } from '../config/limits.js';
import type { Tx } from '../db/client.js';
import { lockUser } from '../db/lock-user.js';
import {
  chunks,
  citations,
  conversations,
  documents,
  documentVersions,
  fileBlobs,
  messages,
} from '../db/schema.js';
import type { IngestQueue } from '../ingestion/queue.js';
import { HttpError } from '../lib/http-error.js';
import type { InspectedFile } from './inspect-file.js';

// These run inside withUser, so row-level security limits every query to the user's own rows.
// That is why none of them filters by user, and why another user's id is simply not found.

const notFound = () => new HttpError(404, 'not_found', 'Document not found');

const {
  id,
  versionNo,
  filename,
  mime,
  sizeBytes,
  pageCount,
  status,
  progress,
  error,
  waitingUntil,
  createdAt,
} = getTableColumns(documentVersions);
const versionColumns = {
  id,
  versionNo,
  filename,
  mime,
  sizeBytes,
  pageCount,
  status,
  progress,
  error,
  waitingUntil,
  createdAt,
  documentId: documentVersions.documentId,
  suggestedQuestions: documentVersions.suggestedQuestions,
};

type DocumentRow = typeof documents.$inferSelect;
type VersionRow = Omit<DocumentVersion, 'createdAt' | 'waitingUntil'> & {
  createdAt: Date;
  waitingUntil: Date | null;
  documentId: string;
  suggestedQuestions: string[] | null;
};

function toVersion({
  documentId: _document,
  suggestedQuestions: _questions,
  ...version
}: VersionRow): DocumentVersion {
  return {
    ...version,
    waitingUntil: version.waitingUntil?.toISOString() ?? null,
    createdAt: version.createdAt.toISOString(),
  };
}

/** Expects the document's versions newest first. */
function toSummary(document: DocumentRow, rows: VersionRow[]) {
  const versions = rows.map(toVersion);
  const [latestVersion] = versions;
  if (!latestVersion) throw new Error(`Document ${document.id} has no versions`);
  return {
    id: document.id,
    title: document.title,
    createdAt: document.createdAt.toISOString(),
    updatedAt: document.updatedAt.toISOString(),
    activeVersion: versions.find((version) => version.id === document.activeVersionId) ?? null,
    latestVersion,
    versions,
    suggestedQuestions:
      rows.find((row) => row.id === document.activeVersionId)?.suggestedQuestions ?? [],
  } satisfies DocumentSummary & { versions: DocumentVersion[] };
}

export async function listDocuments(tx: Tx): Promise<DocumentSummary[]> {
  // One statement, so a change between two queries can't leave a document without versions.
  const rows = await tx
    .select({ document: documents, version: versionColumns })
    .from(documents)
    .innerJoin(documentVersions, eq(documentVersions.documentId, documents.id))
    .orderBy(desc(documents.updatedAt), documents.id, desc(documentVersions.versionNo));

  const grouped = new Map<string, { document: DocumentRow; versions: VersionRow[] }>();
  for (const { document, version } of rows) {
    const group = grouped.get(document.id) ?? { document, versions: [] };
    group.versions.push(version);
    grouped.set(document.id, group);
  }
  return [...grouped.values()].map(({ document, versions }) => {
    const { versions: _, ...summary } = toSummary(document, versions);
    return summary;
  });
}

export async function getDocument(tx: Tx, documentId: string): Promise<DocumentDetail> {
  const rows = await tx
    .select({ document: documents, version: versionColumns })
    .from(documents)
    .innerJoin(documentVersions, eq(documentVersions.documentId, documents.id))
    .where(eq(documents.id, documentId))
    .orderBy(desc(documentVersions.versionNo));
  const [first] = rows;
  if (!first) throw notFound();
  const [active] = await tx
    .select({
      summary: documentVersions.summary,
      keyTopics: documentVersions.keyTopics,
      notes: documentVersions.notes,
      chunkCount: tx.$count(chunks, eq(chunks.versionId, documentVersions.id)),
    })
    .from(documentVersions)
    .where(eq(documentVersions.id, sql`${first.document.activeVersionId}::uuid`));
  return {
    ...toSummary(
      first.document,
      rows.map((row) => row.version),
    ),
    chunkCount: active?.chunkCount ?? 0,
    summary: active?.summary ?? null,
    keyTopics: active?.keyTopics ?? [],
    notes: active?.notes ?? [],
  };
}

export async function getFile(tx: Tx, documentId: string, versionId: string) {
  const [file] = await tx
    .select({
      documentId: documentVersions.documentId,
      filename: documentVersions.filename,
      mime: documentVersions.mime,
      data: fileBlobs.data,
    })
    .from(documentVersions)
    .innerJoin(fileBlobs, eq(fileBlobs.versionId, documentVersions.id))
    .where(eq(documentVersions.id, versionId));
  if (file?.documentId !== documentId) throw notFound();
  return file;
}

export interface DeleteOptions {
  /** Also deletes the conversations with an answer from this document. */
  deleteConversations?: boolean;
}

/**
 * Deletes a document with all its versions, files, passages and jobs. Past answers stay, unless
 * asked otherwise, but nothing is left in their citations.
 */
export async function deleteDocument(
  tx: Tx,
  queue: IngestQueue,
  documentId: string,
  { deleteConversations = false }: DeleteOptions = {},
): Promise<void> {
  await lockUser(tx);
  const { versions } = await getDocument(tx, documentId);
  for (const { id: versionId } of versions) await queue.cancel(tx, { versionId });

  if (deleteConversations) {
    const answeredFromIt = tx
      .select({ id: messages.conversationId })
      .from(messages)
      .innerJoin(citations, eq(citations.messageId, messages.id))
      // Without an answer, the document only came up as a near miss.
      .where(and(eq(citations.documentId, documentId), ne(messages.status, 'abstained')));
    await tx.delete(conversations).where(inArray(conversations.id, answeredFromIt));
  }
  await tx
    .update(citations)
    .set({ citedText: null, documentTitle: null })
    .where(eq(citations.documentId, documentId));
  const { rowCount } = await tx.delete(documents).where(eq(documents.id, documentId));
  if (!rowCount) throw notFound();
}

/** Deletes the versions before the active one, together with what past answers quote from them. */
export async function deleteOldVersions(
  tx: Tx,
  queue: IngestQueue,
  documentId: string,
): Promise<DocumentDetail> {
  await lockUser(tx);
  const { versions, activeVersion } = await getDocument(tx, documentId);
  const old = versions
    .filter((version) => version.versionNo < (activeVersion?.versionNo ?? 0))
    .map((version) => version.id);
  if (old.length > 0) {
    for (const versionId of old) await queue.cancel(tx, { versionId });
    await tx.update(citations).set({ citedText: null }).where(inArray(citations.versionId, old));
    await tx.delete(documentVersions).where(inArray(documentVersions.id, old));
  }
  return getDocument(tx, documentId);
}

/** Queues a version that could not be processed once more. */
export async function retryVersion(
  tx: Tx,
  queue: IngestQueue,
  userId: string,
  documentId: string,
  versionId: string,
): Promise<DocumentDetail> {
  // Checking the status here means that two clicks can't queue it twice.
  const { rowCount } = await tx
    .update(documentVersions)
    .set({ status: 'queued', progress: 0, error: null })
    .where(
      and(
        eq(documentVersions.id, versionId),
        eq(documentVersions.documentId, documentId),
        eq(documentVersions.status, 'failed'),
      ),
    );
  if (!rowCount) {
    const { versions } = await getDocument(tx, documentId);
    if (!versions.some((version) => version.id === versionId)) throw notFound();
    throw new HttpError(409, 'not_failed', 'This version doesn’t need to be retried.');
  }
  await queue.enqueue(tx, { versionId, userId });
  return getDocument(tx, documentId);
}

export interface Upload {
  userId: string;
  filename: string;
  data: Buffer;
  file: InspectedFile;
  /** Adds a version to this document instead of creating one. */
  documentId?: string | undefined;
  /** Creates a document even if one with the same name exists. */
  asNew: boolean;
}

/** Stores an upload and queues it for processing. */
export async function saveUpload(
  tx: Tx,
  queue: IngestQueue,
  limits: Limits,
  upload: Upload,
): Promise<DocumentDetail> {
  const { userId, data } = upload;
  const sha256 = createHash('sha256').update(data).digest('hex');
  const title = upload.filename.replace(/\.[^.]+$/, '');

  // Uploads by one user take turns, so the checks below still hold when the rows are written.
  await lockUser(tx);

  const [duplicate] = await tx
    .select({ documentId: documents.id, title: documents.title })
    .from(documentVersions)
    .innerJoin(documents, eq(documents.id, documentVersions.documentId))
    .where(eq(documentVersions.sha256, sha256))
    .limit(1);
  if (duplicate) {
    throw new HttpError(
      409,
      'duplicate',
      `You already uploaded this file. It’s in “${duplicate.title}”.`,
      { documentId: duplicate.documentId },
    );
  }

  if (!upload.documentId && !upload.asNew) {
    const [similar] = await tx
      .select({ documentId: documents.id, title: documents.title })
      .from(documents)
      .innerJoin(documentVersions, eq(documentVersions.documentId, documents.id))
      .where(
        or(
          eq(sql`lower(${documents.title})`, title.toLowerCase()),
          eq(sql`lower(${documentVersions.filename})`, upload.filename.toLowerCase()),
        ),
      )
      .orderBy(desc(documents.updatedAt))
      .limit(1);
    if (similar) {
      throw new HttpError(
        409,
        'possible_new_version',
        `You already have a document called “${similar.title}”.`,
        { documentId: similar.documentId },
      );
    }
  }

  const [usage] = await tx
    .select({ bytes: sum(documentVersions.sizeBytes).mapWith(Number) })
    .from(documentVersions);
  if ((usage?.bytes ?? 0) + data.length > limits.storageBytesPerUser) {
    throw new HttpError(
      413,
      'storage_full',
      'There isn’t enough space left for this file. Delete a document to make room.',
    );
  }

  const documentId = upload.documentId ?? (await createDocument(tx, limits, userId, title));
  if (upload.documentId) {
    const { rowCount } = await tx
      .update(documents)
      .set({ updatedAt: new Date() })
      .where(eq(documents.id, documentId));
    if (!rowCount) throw notFound();
  }

  const [latest] = await tx
    .select({ versionNo: max(documentVersions.versionNo) })
    .from(documentVersions)
    .where(eq(documentVersions.documentId, documentId));
  const [version] = await tx
    .insert(documentVersions)
    .values({
      documentId,
      userId,
      versionNo: (latest?.versionNo ?? 0) + 1,
      filename: upload.filename,
      mime: upload.file.mime,
      sizeBytes: data.length,
      sha256,
      pageCount: upload.file.pageCount,
    })
    .returning({ id: documentVersions.id });
  if (!version) throw new Error('The new version was not returned');

  await tx.insert(fileBlobs).values({ versionId: version.id, userId, data });
  await queue.enqueue(tx, { versionId: version.id, userId });

  return getDocument(tx, documentId);
}

async function createDocument(tx: Tx, limits: Limits, userId: string, title: string) {
  const [existing] = await tx.select({ count: count() }).from(documents);
  if ((existing?.count ?? 0) >= limits.documentsPerUser) {
    throw new HttpError(
      429,
      'too_many_documents',
      `You can keep up to ${limits.documentsPerUser} documents. Delete one to add another.`,
    );
  }
  const [document] = await tx
    .insert(documents)
    .values({ userId, title })
    .returning({ id: documents.id });
  if (!document) throw new Error('The new document was not returned');
  return document.id;
}
