import { eq, sql, type ExtractTablesWithRelations } from 'drizzle-orm';
import { drizzle, type NodePgQueryResultHKT } from 'drizzle-orm/node-postgres';
import type { PgTransaction } from 'drizzle-orm/pg-core';
import pg from 'pg';
import type { Logger } from '../lib/logger.js';
import * as schema from './schema.js';

export type Tx = PgTransaction<
  NodePgQueryResultHKT,
  typeof schema,
  ExtractTablesWithRelations<typeof schema>
>;

export type Database = ReturnType<typeof createDatabase>;

export function createDatabase(url: string, logger: Logger) {
  const pool = new pg.Pool({ connectionString: url });
  // Without a listener, a dropped idle connection would crash the process.
  pool.on('error', (err) => logger.error({ err }, 'idle database connection failed'));

  const db = drizzle(pool, { schema, casing: 'snake_case' });

  return {
    /**
     * Runs `fn` in a transaction that can only see and change this user's rows.
     * To sign someone up, generate the id first and insert the user under it.
     */
    withUser<T>(userId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
      return db.transaction(async (tx) => {
        await tx.execute(sql`select set_config('app.user_id', ${userId}, true)`);
        return fn(tx);
      });
    },

    /** Login lookup, for when the user is not known yet. */
    async findUserByEmail(email: string) {
      const { rows } = await db.execute<{ id: string; passwordHash: string }>(
        sql`select id, password_hash as "passwordHash" from auth_find_user_by_email(${email})`,
      );
      return rows[0];
    },

    /** Finds an unexpired session by the hash of its token. */
    async findSession(sessionId: string) {
      const { rows } = await db.execute<{ userId: string; expiresAt: number }>(
        sql`select user_id as "userId", extract(epoch from expires_at)::float8 * 1000 as "expiresAt"
              from auth_get_session(${sessionId})`,
      );
      const session = rows[0];
      return session && { userId: session.userId, expiresAt: new Date(session.expiresAt) };
    },

    async ping(): Promise<void> {
      await db.execute(sql`select 1`);
    },

    /** A request that was refused because the quota is used up says so, but doesn't count. */
    async countAiRequest(day: string, service: string, usedUp: boolean): Promise<void> {
      const { aiUsage } = schema;
      const requests = usedUp ? 0 : 1;
      await db
        .insert(aiUsage)
        .values({ day, service, requests, usedUp })
        .onConflictDoUpdate({
          target: [aiUsage.day, aiUsage.service],
          set: {
            requests: sql`${aiUsage.requests} + ${requests}`,
            usedUp: sql`${aiUsage.usedUp} or ${usedUp}`,
          },
        });
    },

    async getAiUsage(day: string) {
      const { service, requests, usedUp } = schema.aiUsage;
      return db
        .select({ service, requests, usedUp })
        .from(schema.aiUsage)
        .where(eq(schema.aiUsage.day, day))
        .orderBy(service);
    },

    close: () => pool.end(),
  };
}
