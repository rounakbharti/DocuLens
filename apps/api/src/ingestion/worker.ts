import { QuotaExhausted } from '../ai/retry.js';
import { ingestVersion, markFailed, postpone, type IngestDeps } from './ingest-version.js';
import type { IngestHandlers, IngestQueue } from './queue.js';

export function createIngestWorker(
  deps: IngestDeps,
  queue: Pick<IngestQueue, 'enqueue'>,
): IngestHandlers {
  return {
    async ingest(job, signal) {
      try {
        await ingestVersion(deps, job, signal);
      } catch (err) {
        // This job counts as done. Its attempts would be used up long before there is a new quota.
        if (!(err instanceof QuotaExhausted)) throw err;
        await postpone(deps, queue, job, err.resetsAt);
      }
    },
    giveUp: (job) =>
      markFailed(deps.db, job, 'Something went wrong while reading this document. Try again.'),
  };
}
