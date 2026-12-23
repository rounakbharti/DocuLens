import { createGemini } from './ai/gemini.js';
import { trackUsage } from './ai/usage.js';
import { createVoyage } from './ai/voyage.js';
import { createApp } from './app.js';
import { loadEnv } from './config/env.js';
import { defaultLimits } from './config/limits.js';
import { createDatabase } from './db/client.js';
import { startIngestQueue } from './ingestion/queue.js';
import { createIngestWorker } from './ingestion/worker.js';
import { consoleAndFiles, createLogger } from './lib/logger.js';

const env = loadEnv();
const logger = createLogger(
  env.LOG_LEVEL,
  env.LOG_FILE === undefined ? undefined : await consoleAndFiles(env.LOG_FILE),
);
const db = createDatabase(env.DATABASE_URL, logger);
const onCall = trackUsage(db, logger);

const voyage = createVoyage({
  apiKey: env.VOYAGE_API_KEY,
  rerankModel: env.VOYAGE_RERANK_MODEL,
  rateLimit: {
    requestsPerMinute: env.VOYAGE_REQUESTS_PER_MINUTE,
    tokensPerMinute: env.VOYAGE_TOKENS_PER_MINUTE,
  },
  onCall,
});
const llm = createGemini({
  apiKey: env.GEMINI_API_KEY,
  model: env.GEMINI_MODEL,
  fallbackModel: env.GEMINI_FALLBACK_MODEL,
  requestsPerMinute: env.GEMINI_REQUESTS_PER_MINUTE,
  onCall,
});

const queue = await startIngestQueue(env.DATABASE_URL, logger);
await queue.process(
  createIngestWorker(
    {
      db,
      embedder: voyage,
      llm,
      logger,
      maxCharacters: defaultLimits.charactersPerDocument,
      maxVisualPages: defaultLimits.visualPagesPerDocument,
    },
    queue,
  ),
);

const server = createApp({
  env,
  logger,
  db,
  queue,
  ai: { embedder: voyage, reranker: voyage, llm, gateThreshold: env.GATE_THRESHOLD },
}).listen(env.PORT, (error) => {
  if (error) {
    logger.fatal({ err: error }, 'could not start the api');
    process.exit(1);
  }
  logger.info({ port: env.PORT }, 'api listening');
});

const FINISH_ANSWERS_MS = 10_000;

/** Finishes what is going on, for as long as that is reasonable. */
async function shutdown(signal: NodeJS.Signals) {
  logger.info({ signal }, 'shutting down');
  // No new requests, but answers that are being written may get to their end.
  const closed = new Promise((resolve) => server.close(resolve));
  setTimeout(() => server.closeAllConnections(), FINISH_ANSWERS_MS).unref();
  // Jobs that are still running need the database.
  await Promise.all([closed, queue.stop()]);
  await db.close();
  logger.info('stopped');
}

let stopping = false;
function handleSignal(signal: NodeJS.Signals) {
  // Both the terminal and the process that started this one may pass it on.
  if (stopping) return;
  stopping = true;
  shutdown(signal).then(
    () => process.exit(0),
    (err: unknown) => {
      logger.error({ err }, 'could not shut down cleanly');
      process.exit(1);
    },
  );
}

process.on('SIGTERM', handleSignal);
process.on('SIGINT', handleSignal);
