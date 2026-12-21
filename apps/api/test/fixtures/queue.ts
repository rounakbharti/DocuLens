import type { IngestQueue } from '../../src/ingestion/queue.js';

/** For tests that never upload anything. */
export const unusedQueue: IngestQueue = {
  enqueue: () => Promise.reject(new Error('Nothing should be queued in this test')),
  cancel: () => Promise.resolve(),
  process: () => Promise.resolve(),
  stop: () => Promise.resolve(),
};
