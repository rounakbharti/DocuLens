import { createHash, randomBytes } from 'node:crypto';
import { and, eq, lt } from 'drizzle-orm';
import type { Database, Tx } from '../db/client.js';
import { sessions } from '../db/schema.js';

const DAY = 24 * 60 * 60 * 1000;
export const SESSION_LIFETIME = 30 * DAY;
const RENEW_BELOW = 15 * DAY;

const newExpiry = () => new Date(Date.now() + SESSION_LIFETIME);

/** Only the hash is stored, so a leaked database does not contain usable sessions. */
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** Starts a session and returns the token for the cookie. */
export async function createSession(tx: Tx, userId: string): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await tx
    .delete(sessions)
    .where(and(eq(sessions.userId, userId), lt(sessions.expiresAt, new Date())));
  await tx.insert(sessions).values({ id: hashToken(token), userId, expiresAt: newExpiry() });
  return token;
}

/** Looks a session up and extends it once half its lifetime has passed. */
export async function resumeSession(db: Database, token: string) {
  const id = hashToken(token);
  const session = await db.findSession(id);
  if (!session) return undefined;

  const renewed = session.expiresAt.getTime() - Date.now() < RENEW_BELOW;
  if (renewed) {
    await db.withUser(session.userId, (tx) =>
      tx.update(sessions).set({ expiresAt: newExpiry() }).where(eq(sessions.id, id)),
    );
  }
  return { userId: session.userId, renewed };
}

export async function endSession(db: Database, token: string): Promise<void> {
  const id = hashToken(token);
  const session = await db.findSession(id);
  if (session) {
    await db.withUser(session.userId, (tx) => tx.delete(sessions).where(eq(sessions.id, id)));
  }
}
