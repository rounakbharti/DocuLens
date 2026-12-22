import { sql } from 'drizzle-orm';
import { fromDrizzle, PgBoss } from 'pg-boss';
import type { Tx } from '../db/client.js';
import type { Logger } from '../lib/logger.js';

export const INGEST_QUEUE = 'ingest-version';
/** Jobs end up here once every attempt has failed, also when the process died each time. */
const GIVEN_UP_QUEUE = 'ingest-version-given-up';

const HOUR = 60 * 60;
const CONCURRENT_JOBS = 2;
const STOP_TIMEOUT_MS = 15_000;

/** Ids only. The queue is outside row-level security, so document content must not go in it. */
export interface IngestJob {
  versionId: string;
  userId: string;
  /** Processes a version again that is ready already. */
  reindex?: boolean;
}

export interface IngestHandlers {
  /** Runs again later if it throws. */
  ingest(job: IngestJob, signal: AbortSignal): Promise<void>;
  /** Called when the job won't be tried again. */
  giveUp(job: IngestJob): Promise<void>;
}

export interface IngestQueue {
  /** Queues the job as part of the transaction: if that rolls back, there is no job. */
  enqueue(tx: Tx, job: IngestJob, startAfter?: Date): Promise<void>;
  /**
   * Removes all jobs of a version or a user as part of the transaction. One that is running is
   * told to stop, and can't store anything by then because its version is gone.
   */
  cancel(tx: Tx, match: { versionId: string } | { userId: string }): Promise<void>;
  /** Starts working on queued jobs, including those from before a restart. */
  process(handlers: IngestHandlers): Promise<void>;
  stop(): Promise<void>;
}

export interface QueueOptions {
  /** Seconds before a failed job is tried again. Doubles each time. */
  retryDelay?: number;
}

export async function startIngestQueue(
  databaseUrl: string,
  logger: Logger,
  { retryDelay = 5 }: QueueOptions = {},
): Promise<IngestQueue> {
  // The migrations create the schema, since the app role is not allowed to.
  const boss = new PgBoss({ connectionString: databaseUrl, createSchema: false, max: 3 });
  boss.on('error', (err) => logger.error({ err }, 'job queue error'));

  await boss.start();
  await boss.createQueue(GIVEN_UP_QUEUE, { retryLimit: 10, retryBackoff: true });
  const options = {
    retryLimit: 3,
    retryDelay,
    retryBackoff: true,
    deadLetter: GIVEN_UP_QUEUE,
    // Long documents take a while on a low embedding rate limit. The heartbeat is what notices
    // that a worker is gone.
    expireInSeconds: 3 * HOUR,
    heartbeatSeconds: 60,
  };
  await boss.createQueue(INGEST_QUEUE, options);
  // Creating a queue that exists leaves its options as they were.
  await boss.updateQueue(INGEST_QUEUE, options);

  return {
    async enqueue(tx, { versionId, userId, reindex = false }, startAfter) {
      await boss.send(
        INGEST_QUEUE,
        { versionId, userId, ...(reindex && { reindex }) },
        // New uploads go first, because someone is waiting for them.
        {
          db: fromDrizzle(tx, sql),
          priority: reindex ? -1 : 0,
          ...(startAfter && { startAfter }),
        },
      );
    },

    async cancel(tx, match) {
      const db = fromDrizzle(tx, sql);
      for (const name of [INGEST_QUEUE, GIVEN_UP_QUEUE]) {
        const jobs = await boss.findJobs(name, { data: match, db });
        if (jobs.length > 0) {
          await boss.deleteJob(
            name,
            jobs.map(({ id }) => id),
            { db },
          );
        }
      }
    },

    async process({ ingest, giveUp }) {
      await boss.work<IngestJob>(
        INGEST_QUEUE,
        { localConcurrency: CONCURRENT_JOBS, pollingIntervalSeconds: 1 },
        async ([job]) => {
          if (!job) return;
          try {
            await ingest(job.data, job.signal);
          } catch (err) {
            logger.error(
              { err, versionId: job.data.versionId, retryCount: job.retryCount },
              'could not process the document',
            );
            // The queue stores the error it gets, and the original may quote the document.
            // eslint-disable-next-line preserve-caught-error
            throw new Error('Processing failed, see the logs');
          }
        },
      );
      await boss.work<IngestJob>(
        GIVEN_UP_QUEUE,
        { pollingIntervalSeconds: 1 },
        async ([job]) => job && giveUp(job.data),
      );
    },

    // Most jobs are done by then. The others run again after the restart.
    stop: () => boss.stop({ timeout: STOP_TIMEOUT_MS }),
  };
}
