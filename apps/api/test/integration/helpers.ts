import { randomUUID } from 'node:crypto';
import { inject } from 'vitest';
import { hashToken } from '../../src/auth/sessions.js';
import { createDatabase, type Database } from '../../src/db/client.js';
import * as schema from '../../src/db/schema.js';
import { createLogger } from '../../src/lib/logger.js';

export const connect = () => createDatabase(inject('appUrl'), createLogger('silent'));

/** Creates a user with one processed document and a conversation that cites it. */
export async function seedUser(db: Database) {
  const userId = randomUUID();
  const documentId = randomUUID();
  const versionId = randomUUID();
  const chunkId = randomUUID();
  const conversationId = randomUUID();
  const messageId = randomUUID();
  const citationId = randomUUID();
  const token = randomUUID();
  const sessionId = hashToken(token);
  const email = `${userId}@example.com`;

  await db.withUser(userId, async (tx) => {
    await tx.insert(schema.users).values({ id: userId, email, passwordHash: 'hash' });
    await tx
      .insert(schema.sessions)
      .values({ id: sessionId, userId, expiresAt: new Date(Date.now() + 60_000) });
    await tx.insert(schema.documents).values({ id: documentId, userId, title: 'Lease' });
    await tx.insert(schema.documentVersions).values({
      id: versionId,
      documentId,
      userId,
      versionNo: 1,
      filename: 'lease.pdf',
      mime: 'application/pdf',
      sizeBytes: 4,
      sha256: 'abc',
      status: 'ready',
    });
    await tx.update(schema.documents).set({ activeVersionId: versionId });
    await tx.insert(schema.fileBlobs).values({ versionId, userId, data: Buffer.from('%PDF') });
    await tx.insert(schema.chunks).values({
      id: chunkId,
      versionId,
      documentId,
      userId,
      ordinal: 0,
      text: 'Deposits are refunded within thirty days.',
      contextHeader: 'Lease agreement',
      tokenCount: 7,
      embedding: Array.from({ length: schema.EMBEDDING_DIMENSIONS }, (_, i) => (i === 0 ? 1 : 0)),
    });
    await tx.insert(schema.conversations).values({ id: conversationId, userId, title: 'Deposit' });
    await tx.insert(schema.messages).values({
      id: messageId,
      conversationId,
      userId,
      role: 'assistant',
      content: 'Within thirty days.',
      status: 'answered',
    });
    await tx.insert(schema.citations).values({
      id: citationId,
      messageId,
      userId,
      chunkId,
      documentId,
      versionId,
      page: 1,
      citedText: 'refunded within thirty days',
      documentTitle: 'Lease',
    });
  });

  const cookie = `dl_session=${token}`;
  return { userId, email, cookie, sessionId, documentId, versionId, chunkId, messageId };
}

export type SeededUser = Awaited<ReturnType<typeof seedUser>>;
