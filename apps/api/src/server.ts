import { createApp } from './app.js';
import { loadEnv } from './config/env.js';
import { createLogger } from './lib/logger.js';

const env = loadEnv();
const logger = createLogger(env.LOG_LEVEL);

const server = createApp({ env, logger }).listen(env.PORT, (error) => {
  if (error) {
    logger.fatal({ err: error }, 'could not start the api');
    process.exit(1);
  }
  logger.info({ port: env.PORT }, 'api listening');
});

function shutdown() {
  server.close(() => process.exit(0));
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
