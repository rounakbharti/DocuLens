import { createApp } from './app.js';
import { loadEnv } from './config/env.js';
import { createDatabase } from './db/client.js';
import { startIngestQueue } from './ingestion/queue.js';
import { createLogger } from './lib/logger.js';

const env = loadEnv();
const logger = createLogger(env.LOG_LEVEL);
const db = createDatabase(env.DATABASE_URL, logger);

const queue = await startIngestQueue(env.DATABASE_URL, logger);

const server = createApp({ env, logger, db, queue }).listen(env.PORT, (error) => {
  if (error) {
    logger.fatal({ err: error }, 'could not start the api');
    process.exit(1);
  }
  logger.info({ port: env.PORT }, 'api listening');
});

function shutdown() {
  server.close(() => {
    void Promise.allSettled([queue.stop(), db.close()]).then(() => process.exit(0));
  });
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
