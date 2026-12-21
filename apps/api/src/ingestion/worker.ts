import { ingestVersion, markFailed, type IngestDeps } from './ingest-version.js';
import type { IngestHandlers } from './queue.js';

export function createIngestWorker(deps: IngestDeps): IngestHandlers {
  return {
    ingest: (job, signal) => ingestVersion(deps, job, signal),
    giveUp: (job) =>
      markFailed(deps.db, job, 'Something went wrong while reading this document. Try again.'),
  };
}
