import type pg from 'pg';
import type { Database } from '../db/client.js';
import type { IngestQueue } from './queue.js';

interface ReindexDeps {
  /** Connected as the schema owner, because it looks at the documents of every user. */
  admin: Pick<pg.Client, 'query'>;
  db: Database;
  queue: IngestQueue;
}

/**
 * Queues the version in use of every document to be processed again, or only those of one user.
 * Older versions have no passages, so there is nothing to renew. Returns how many were queued.
 */
export async function queueReindex(
  { admin, db, queue }: ReindexDeps,
  email?: string,
): Promise<number> {
  const { rows } = await admin.query<{ versionId: string; userId: string }>(
    `select d.active_version_id as "versionId", d.user_id as "userId"
     from documents d join users u on u.id = d.user_id
     where d.active_version_id is not null and ($1::text is null or lower(u.email) = lower($1))
     order by d.updated_at desc`,
    [email ?? null],
  );
  for (const { versionId, userId } of rows) {
    await db.withUser(userId, (tx) => queue.enqueue(tx, { versionId, userId, reindex: true }));
  }
  return rows.length;
}
