import { createHash } from 'node:crypto';
import { and, asc, desc, eq, inArray, isNotNull } from 'drizzle-orm';
import type { Tx } from '../db/client.js';
import { chunks, citations, documents, documentVersions, messages } from '../db/schema.js';
import type { AnswerDraft, Question } from '../rag/answer.js';
import { isFollowUp } from '../rag/follow-up.js';
import { PENALTIES, SYSTEM, WRITTEN_OUT, YES_OR_NO } from '../rag/prompt.js';

// Like the stores, these run inside withUser, so an answer is only ever reused for its own user.

/**
 * A hash of everything that an answer depends on: the question, the current versions of the
 * documents it is asked about, and the instructions to the model. What was said before only counts
 * for a question that refers to it.
 */
export async function answerKeyFor(
  tx: Tx,
  { text, documentIds, history }: Omit<Question, 'userId'>,
): Promise<string> {
  const versions = await tx
    .select({ id: documents.activeVersionId })
    .from(documents)
    .where(
      and(isNotNull(documents.activeVersionId), documentIds && inArray(documents.id, documentIds)),
    )
    .orderBy(asc(documents.activeVersionId));
  const parts = [
    SYSTEM,
    PENALTIES,
    YES_OR_NO,
    text.replace(/\s+/g, ' ').trim().toLowerCase(),
    versions.map(({ id }) => id),
    isFollowUp(text, history) ? [WRITTEN_OUT, history] : [],
  ];
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}

/** The latest answer with this key, if all its sources can still be shown. */
export async function findAnswer(tx: Tx, answerKey: string): Promise<AnswerDraft | undefined> {
  const [message] = await tx
    .select({ id: messages.id, content: messages.content })
    .from(messages)
    .where(and(eq(messages.answerKey, answerKey), eq(messages.status, 'answered')))
    .orderBy(desc(messages.createdAt))
    .limit(1);
  if (!message) return undefined;

  const rows = await tx
    .select({
      position: citations.position,
      chunkId: citations.chunkId,
      documentId: citations.documentId,
      documentTitle: citations.documentTitle,
      versionId: citations.versionId,
      versionNo: documentVersions.versionNo,
      page: citations.page,
      quote: citations.citedText,
      section: chunks.sectionPath,
      passage: chunks.text,
    })
    .from(citations)
    .leftJoin(documentVersions, eq(documentVersions.id, citations.versionId))
    .leftJoin(chunks, eq(chunks.id, citations.chunkId))
    .where(eq(citations.messageId, message.id))
    .orderBy(asc(citations.position));
  const complete = rows.flatMap(({ chunkId, ...citation }) =>
    chunkId === null || citation.quote === null ? [] : [{ ...citation, chunkId }],
  );
  if (complete.length < rows.length) return undefined;
  return { content: message.content, citations: complete, status: 'answered' };
}
