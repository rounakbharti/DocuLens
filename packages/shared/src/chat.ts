import { z } from 'zod';

export const MAX_QUESTION_LENGTH = 2000;
export const MAX_TITLE_LENGTH = 100;

/** A quote that backs up part of an answer. */
export const Citation = z.object({
  /** The number shown in the answer, such as [1]. */
  position: z.number().int(),
  /** Null once the document is deleted, like everything else about it. */
  documentId: z.uuid().nullable(),
  documentTitle: z.string().nullable(),
  versionId: z.uuid().nullable(),
  versionNo: z.number().int().nullable(),
  /** Null for formats without pages. */
  page: z.number().int().nullable(),
  /**
   * The quoted words as they appear in the document, with " … " where parts were left out.
   * Null once the document, or the version it was in, is deleted.
   */
  quote: z.string().nullable(),
  section: z.string().nullable(),
  /** The text around the quote. Null once a newer version has replaced the quoted one. */
  passage: z.string().nullable(),
});

export const Message = z.object({
  id: z.uuid(),
  role: z.enum(['user', 'assistant']),
  /** Markdown. Answers refer to their citations as [1], [2] and so on. */
  content: z.string(),
  /** Null for questions. */
  status: z.enum(['answered', 'abstained', 'error', 'interrupted']).nullable(),
  /** Set if there is no answer because the daily AI quota was used up: when there is a new one. */
  retryAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  /** For an abstained message, the passages that came closest. They are not an answer. */
  citations: z.array(Citation),
});

export const Conversation = z.object({
  id: z.uuid(),
  title: z.string(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

/** Messages are listed oldest first. */
export const ConversationDetail = Conversation.extend({ messages: z.array(Message) });
export const ConversationList = z.object({ conversations: z.array(Conversation) });

/** What the API streams while it answers, as the data of server-sent events. */
export const ChatEvent = z.discriminatedUnion('type', [
  z.object({ type: z.literal('status'), step: z.enum(['searching', 'answering', 'busy']) }),
  /** Citations used by the text that follows, in addition to earlier ones. */
  z.object({ type: z.literal('citations'), citations: z.array(Citation) }),
  /** More text, to be added to what came before. */
  z.object({ type: z.literal('delta'), text: z.string() }),
  /** The answer is complete and saved. */
  z.object({ type: z.literal('done'), message: Message }),
  z.object({ type: z.literal('error'), message: z.string() }),
]);

export type Citation = z.infer<typeof Citation>;
export type Message = z.infer<typeof Message>;
export type Conversation = z.infer<typeof Conversation>;
export type ConversationDetail = z.infer<typeof ConversationDetail>;
export type ConversationList = z.infer<typeof ConversationList>;
export type ChatEvent = z.infer<typeof ChatEvent>;
