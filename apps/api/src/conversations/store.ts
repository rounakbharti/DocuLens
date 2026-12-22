import {
  MAX_TITLE_LENGTH,
  type Conversation,
  type ConversationDetail,
  type Message,
} from '@doculens/shared';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import type { Tx } from '../db/client.js';
import { lockUser } from '../db/lock-user.js';
import {
  chunks,
  citations,
  conversations,
  documents,
  documentVersions,
  messages,
} from '../db/schema.js';
import { HttpError } from '../lib/http-error.js';
import type { AnswerDraft } from '../rag/answer.js';
import type { Turn } from '../rag/prompt.js';

// Like the document store, these run inside withUser and only see the user's own rows.

const UNTITLED = 'New conversation';
const HISTORY_TURNS = 3;

const notFound = () => new HttpError(404, 'not_found', 'Conversation not found');

const toConversation = (row: typeof conversations.$inferSelect): Conversation => ({
  id: row.id,
  title: row.title,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

export async function listConversations(tx: Tx): Promise<Conversation[]> {
  const rows = await tx.select().from(conversations).orderBy(desc(conversations.updatedAt));
  return rows.map(toConversation);
}

export async function createConversation(tx: Tx, userId: string): Promise<Conversation> {
  const [row] = await tx.insert(conversations).values({ userId, title: UNTITLED }).returning();
  if (!row) throw new Error('The new conversation was not returned');
  return toConversation(row);
}

async function readMessages(tx: Tx, conversationId: string): Promise<Message[]> {
  const rows = await tx
    .select()
    .from(messages)
    .where(eq(messages.conversationId, conversationId))
    .orderBy(asc(messages.createdAt));
  const cited = await tx
    .select({
      messageId: citations.messageId,
      position: citations.position,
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
    .innerJoin(messages, eq(messages.id, citations.messageId))
    .leftJoin(documentVersions, eq(documentVersions.id, citations.versionId))
    .leftJoin(chunks, eq(chunks.id, citations.chunkId))
    .where(eq(messages.conversationId, conversationId))
    .orderBy(asc(citations.position));

  return rows.map(({ id, role, content, status, retryAt, createdAt }) => ({
    id,
    role,
    content,
    status,
    retryAt: retryAt?.toISOString() ?? null,
    createdAt: createdAt.toISOString(),
    citations: cited.flatMap(({ messageId, ...citation }) => (messageId === id ? citation : [])),
  }));
}

export async function getConversation(tx: Tx, id: string): Promise<ConversationDetail> {
  const [row] = await tx.select().from(conversations).where(eq(conversations.id, id));
  if (!row) throw notFound();
  return { ...toConversation(row), messages: await readMessages(tx, id) };
}

export async function renameConversation(tx: Tx, id: string, title: string): Promise<Conversation> {
  const [row] = await tx
    .update(conversations)
    // Renaming is no reason to move it to the top of the list.
    .set({ title, updatedAt: sql`${conversations.updatedAt}` })
    .where(eq(conversations.id, id))
    .returning();
  if (!row) throw notFound();
  return toConversation(row);
}

export async function deleteConversation(tx: Tx, id: string): Promise<void> {
  const { rowCount } = await tx.delete(conversations).where(eq(conversations.id, id));
  if (!rowCount) throw notFound();
}

/** The last answered questions, oldest first. Leaves out answers whose source was deleted. */
export async function getHistory(tx: Tx, conversationId: string): Promise<Turn[]> {
  const { messages: all } = await getConversation(tx, conversationId);
  const turns = all.flatMap((message, i): Turn[] => {
    const question = all[i - 1];
    if (message.status !== 'answered' || question?.role !== 'user') return [];
    if (message.citations.some(({ quote }) => quote === null)) return [];
    return [{ question: question.content, answer: message.content.replace(/ ?\[\d+\]/g, '') }];
  });
  return turns.slice(-HISTORY_TURNS);
}

function titleFrom(question: string): string {
  const line = question.replace(/\s+/g, ' ').trim();
  if (line.length <= MAX_TITLE_LENGTH) return line;
  return `${line.slice(0, MAX_TITLE_LENGTH - 1).replace(/\s+\S*$/, '')}…`;
}

export interface FinishedTurn {
  conversationId: string;
  userId: string;
  question: string;
  askedAt: Date;
  answer: AnswerDraft;
  /** Lets the same question reuse the answer. */
  answerKey?: string | undefined;
  /** When asking again makes sense, if there is no answer because the daily quota is used up. */
  retryAt?: Date | undefined;
}

/** An attempt that failed without a word of an answer makes way when the question is repeated. */
async function deleteFailedAttempt(tx: Tx, conversationId: string, question: string) {
  const [answer, asked] = await tx
    .select()
    .from(messages)
    .where(eq(messages.conversationId, conversationId))
    .orderBy(desc(messages.createdAt))
    .limit(2);
  if (answer?.status !== 'error' || answer.content !== '' || asked?.content !== question) return;
  await tx.delete(messages).where(inArray(messages.id, [answer.id, asked.id]));
}

/** Saves a question together with its answer. */
export async function saveTurn(tx: Tx, turn: FinishedTurn): Promise<Message> {
  const { conversationId, userId, question, askedAt, answer, answerKey, retryAt } = turn;
  await lockUser(tx);
  const { rowCount } = await tx
    .update(conversations)
    .set({ updatedAt: new Date() })
    .where(eq(conversations.id, conversationId));
  if (!rowCount) throw notFound();
  await tx
    .update(conversations)
    .set({ title: titleFrom(question) })
    .where(and(eq(conversations.id, conversationId), eq(conversations.title, UNTITLED)));

  await deleteFailedAttempt(tx, conversationId, question);
  await tx
    .insert(messages)
    .values({ conversationId, userId, role: 'user', content: question, createdAt: askedAt });
  const [message] = await tx
    .insert(messages)
    .values({
      conversationId,
      userId,
      role: 'assistant',
      content: answer.content,
      status: answer.status,
      retryAt: answer.status === 'error' ? retryAt : null,
      answerKey: answer.status === 'answered' ? answerKey : null,
      // After the question, even when the clock hasn't moved in between.
      createdAt: new Date(Math.max(Date.now(), askedAt.getTime() + 1)),
    })
    .returning({ id: messages.id });
  if (!message) throw new Error('The new message was not returned');
  await saveCitations(tx, userId, message.id, answer.citations);

  const saved = (await readMessages(tx, conversationId)).find(({ id }) => id === message.id);
  if (!saved) throw new Error('The saved message was not found');
  return saved;
}

async function saveCitations(
  tx: Tx,
  userId: string,
  messageId: string,
  cited: AnswerDraft['citations'],
): Promise<void> {
  if (cited.length === 0) return;
  // Since the search, a document may have been deleted or replaced by a new version. Deleting waits
  // for the lock on the user, and the locks on the passages hold off a new version.
  const documentIds = await tx
    .select({ id: documents.id })
    .from(documents)
    .where(
      inArray(
        documents.id,
        cited.flatMap((citation) => citation.documentId ?? []),
      ),
    );
  const versionIds = await tx
    .select({ id: documentVersions.id })
    .from(documentVersions)
    .where(
      inArray(
        documentVersions.id,
        cited.flatMap((citation) => citation.versionId ?? []),
      ),
    );
  const chunkIds = await tx
    .select({ id: chunks.id })
    .from(chunks)
    .where(
      inArray(
        chunks.id,
        cited.map((citation) => citation.chunkId),
      ),
    )
    .for('key share');

  await tx.insert(citations).values(
    cited.map(({ position, page, documentTitle, ...citation }) => {
      const hasDocument = documentIds.some(({ id }) => id === citation.documentId);
      const hasVersion = versionIds.some(({ id }) => id === citation.versionId);
      return {
        messageId,
        userId,
        position,
        page,
        documentTitle: hasDocument ? documentTitle : null,
        chunkId: chunkIds.some(({ id }) => id === citation.chunkId) ? citation.chunkId : null,
        documentId: hasDocument ? citation.documentId : null,
        versionId: hasVersion ? citation.versionId : null,
        citedText: hasVersion ? citation.quote : null,
      };
    }),
  );
}
