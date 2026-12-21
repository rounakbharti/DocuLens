import { sql } from 'drizzle-orm';
import { fromDrizzle, PgBoss } from 'pg-boss';
import type { Tx } from '../db/client.js';
import type { Logger } from '../lib/logger.js';

export const INGEST_QUEUE = 'ingest-version';

/** Ids only. The queue is outside row-level security, so document content must not go in it. */
export interface IngestJob {
  versionId: string;
  userId: string;
}

export interface IngestQueue {
  /** Queues the job as part of the transaction: if that rolls back, there is no job. */
  enqueue(tx: Tx, job: IngestJob): Promise<void>;
  stop(): Promise<void>;
}

export async function startIngestQueue(databaseUrl: string, logger: Logger): Promise<IngestQueue> {
  // The migrations create the schema, since the app role is not allowed to.
  const boss = new PgBoss({ connectionString: databaseUrl, createSchema: false, max: 3 });
  boss.on('error', (err) => logger.error({ err }, 'job queue error'));

  await boss.start();
  await boss.createQueue(INGEST_QUEUE, { retryLimit: 3, retryBackoff: true });

  return {
    async enqueue(tx, { versionId, userId }) {
      await boss.send(INGEST_QUEUE, { versionId, userId }, { db: fromDrizzle(tx, sql) });
    },
    stop: () => boss.stop(),
  };
}
