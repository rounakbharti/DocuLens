import { createGemini } from './ai/gemini.js';
import { createVoyage } from './ai/voyage.js';
import { createApp } from './app.js';
import { loadEnv } from './config/env.js';
import { defaultLimits } from './config/limits.js';
import { createDatabase } from './db/client.js';
import { startIngestQueue } from './ingestion/queue.js';
import { createIngestWorker } from './ingestion/worker.js';
import { createLogger } from './lib/logger.js';

const env = loadEnv();
const logger = createLogger(env.LOG_LEVEL);
const db = createDatabase(env.DATABASE_URL, logger);

const voyage = createVoyage({
  apiKey: env.VOYAGE_API_KEY,
  rerankModel: env.VOYAGE_RERANK_MODEL,
  rateLimit: {
    requestsPerMinute: env.VOYAGE_REQUESTS_PER_MINUTE,
    tokensPerMinute: env.VOYAGE_TOKENS_PER_MINUTE,
  },
});
const llm = createGemini({
  apiKey: env.GEMINI_API_KEY,
  model: env.GEMINI_MODEL,
  fallbackModel: env.GEMINI_FALLBACK_MODEL,
  requestsPerMinute: env.GEMINI_REQUESTS_PER_MINUTE,
});

const queue = await startIngestQueue(env.DATABASE_URL, logger);
await queue.process(
  createIngestWorker({
    db,
    embedder: voyage,
    llm,
    logger,
    maxCharacters: defaultLimits.charactersPerDocument,
    maxVisualPages: defaultLimits.visualPagesPerDocument,
  }),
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

function shutdown() {
  server.close(() => {
    // Jobs that are still running need the database.
    void queue
      .stop()
      .then(() => db.close())
      .finally(() => process.exit(0));
  });
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
