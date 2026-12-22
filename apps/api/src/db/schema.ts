import { sql, type SQL } from 'drizzle-orm';
import {
  boolean,
  check,
  customType,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
  vector,
} from 'drizzle-orm/pg-core';

// Child tables repeat user_id for row-level security. Their foreign keys include it, because
// foreign key checks ignore row-level security and would otherwise accept another user's row.
//
// Foreign keys that clear a single column on delete, and all row-level security, live in the
// hand-written migration since Drizzle cannot express them.

export const EMBEDDING_DIMENSIONS = 1024;

const bytea = customType<{ data: Buffer }>({ dataType: () => 'bytea' });
const tsvector = customType<{ data: string }>({ dataType: () => 'tsvector' });

const id = () => uuid().primaryKey().defaultRandom();
const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp({ withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());
const ownerId = () =>
  uuid()
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' });

export const versionStatus = pgEnum('version_status', ['queued', 'processing', 'ready', 'failed']);
export const chunkKind = pgEnum('chunk_kind', ['text', 'table']);
export const messageRole = pgEnum('message_role', ['user', 'assistant']);
export const messageStatus = pgEnum('message_status', [
  'answered',
  'abstained',
  'error',
  'interrupted',
]);

export const users = pgTable(
  'users',
  {
    id: id(),
    email: text().notNull().unique(),
    passwordHash: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [check('users_email_lowercase', sql`${t.email} = lower(${t.email})`)],
);

export const sessions = pgTable(
  'sessions',
  {
    /** SHA-256 of the session token. The token itself is only ever in the cookie. */
    id: text().primaryKey(),
    userId: ownerId(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.userId), index().on(t.expiresAt)],
);

export const documents = pgTable(
  'documents',
  {
    id: id(),
    userId: ownerId(),
    title: text().notNull(),
    /** The only version that is searched. */
    activeVersionId: uuid(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [unique().on(t.id, t.userId), index().on(t.userId), index().on(t.activeVersionId)],
);

export const documentVersions = pgTable(
  'document_versions',
  {
    id: id(),
    documentId: uuid().notNull(),
    userId: ownerId(),
    versionNo: integer().notNull(),
    filename: text().notNull(),
    mime: text().notNull(),
    sizeBytes: integer().notNull(),
    sha256: text().notNull(),
    pageCount: integer(),
    status: versionStatus().notNull().default('queued'),
    progress: integer().notNull().default(0),
    error: text(),
    summary: text(),
    keyTopics: jsonb().$type<string[]>(),
    suggestedQuestions: jsonb().$type<string[]>(),
    /** What the user should know about how the file was read. */
    notes: jsonb().$type<string[]>(),
    /** Set while processing has to wait for a new daily quota of the AI service. */
    waitingUntil: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({
      name: 'document_versions_document_fk',
      columns: [t.documentId, t.userId],
      foreignColumns: [documents.id, documents.userId],
    }).onDelete('cascade'),
    unique().on(t.documentId, t.versionNo),
    unique().on(t.id, t.userId),
    unique().on(t.id, t.documentId, t.userId),
    index().on(t.userId, t.documentId),
    check('document_versions_progress_range', sql`${t.progress} between 0 and 100`),
  ],
);

export const fileBlobs = pgTable(
  'file_blobs',
  {
    versionId: uuid().primaryKey(),
    userId: ownerId(),
    data: bytea().notNull(),
  },
  (t) => [
    foreignKey({
      name: 'file_blobs_version_fk',
      columns: [t.versionId, t.userId],
      foreignColumns: [documentVersions.id, documentVersions.userId],
    }).onDelete('cascade'),
    index().on(t.userId),
  ],
);

export const chunks = pgTable(
  'chunks',
  {
    id: id(),
    versionId: uuid().notNull(),
    documentId: uuid().notNull(),
    userId: ownerId(),
    ordinal: integer().notNull(),
    text: text().notNull(),
    contextHeader: text().notNull().default(''),
    pageStart: integer(),
    pageEnd: integer(),
    /** Where each page starts in the text, to tell which page a quote is on. */
    pageOffsets: jsonb().$type<{ page: number; offset: number }[]>(),
    sectionPath: text(),
    kind: chunkKind().notNull().default('text'),
    tokenCount: integer().notNull(),
    embedding: vector({ dimensions: EMBEDDING_DIMENSIONS }),
    tsv: tsvector().generatedAlwaysAs(
      (): SQL => sql`to_tsvector('english', ${chunks.contextHeader} || ' ' || ${chunks.text})`,
    ),
  },
  (t) => [
    foreignKey({
      name: 'chunks_version_fk',
      columns: [t.versionId, t.documentId, t.userId],
      foreignColumns: [documentVersions.id, documentVersions.documentId, documentVersions.userId],
    }).onDelete('cascade'),
    unique().on(t.versionId, t.ordinal),
    unique().on(t.id, t.userId),
    index().on(t.userId, t.documentId),
    index('chunks_embedding_idx').using('hnsw', t.embedding.op('vector_cosine_ops')),
    index('chunks_tsv_idx').using('gin', t.tsv),
  ],
);

export const conversations = pgTable(
  'conversations',
  {
    id: id(),
    userId: ownerId(),
    title: text().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [unique().on(t.id, t.userId), index().on(t.userId, t.updatedAt)],
);

export const messages = pgTable(
  'messages',
  {
    id: id(),
    conversationId: uuid().notNull(),
    userId: ownerId(),
    role: messageRole().notNull(),
    content: text().notNull(),
    /** Outcome of an assistant message, null for user messages. */
    status: messageStatus(),
    /** For an answer that failed because the daily quota was used up, when there is a new one. */
    retryAt: timestamp({ withTimezone: true }),
    /** What an answer depends on, as a hash. The same question can then reuse it. */
    answerKey: text(),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({
      name: 'messages_conversation_fk',
      columns: [t.conversationId, t.userId],
      foreignColumns: [conversations.id, conversations.userId],
    }).onDelete('cascade'),
    unique().on(t.id, t.userId),
    index().on(t.conversationId, t.createdAt),
    index().on(t.userId, t.answerKey),
  ],
);

/**
 * Outlives its source: the references go null when a chunk, version or document is deleted. The
 * quote goes with its version, and the title with the document.
 */
export const citations = pgTable(
  'citations',
  {
    id: id(),
    messageId: uuid().notNull(),
    userId: ownerId(),
    chunkId: uuid(),
    documentId: uuid(),
    versionId: uuid(),
    /** The number that stands for this citation in the message. */
    position: integer().notNull().default(1),
    page: integer(),
    citedText: text(),
    documentTitle: text(),
  },
  (t) => [
    foreignKey({
      name: 'citations_message_fk',
      columns: [t.messageId, t.userId],
      foreignColumns: [messages.id, messages.userId],
    }).onDelete('cascade'),
    index().on(t.messageId),
    index().on(t.userId, t.documentId),
    index().on(t.chunkId),
    index().on(t.versionId),
    index().on(t.documentId),
  ],
);

/** Requests to the AI services per day, for all users together because they share the quota. */
export const aiUsage = pgTable(
  'ai_usage',
  {
    day: date().notNull(),
    /** The name of the service or the model. */
    service: text().notNull(),
    requests: integer().notNull().default(0),
    /** Whether a request was refused because the daily quota was used up. */
    usedUp: boolean().notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.day, t.service] })],
);
