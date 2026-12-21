import { parseArgs } from 'node:util';
import pg from 'pg';
import { loadEnv, loadEnvFile, parseMigrationEnv } from './config/env.js';
import { createDatabase } from './db/client.js';
import { startIngestQueue } from './ingestion/queue.js';
import { createLogger } from './lib/logger.js';
import { queueReindex } from './ingestion/reindex.js';

// Processes documents again, for example after a change to how they are split. Searches use the
// passages there are until the new ones are ready. The work itself is done by the running API.

const logger = createLogger('info');

try {
  const { values } = parseArgs({
    // pnpm passes its own separator along.
    args: process.argv.slice(2).filter((arg) => arg !== '--'),
    options: { user: { type: 'string' }, all: { type: 'boolean', default: false } },
  });
  if (values.all === Boolean(values.user)) {
    throw new Error('Pass either --user <email> or --all');
  }

  loadEnvFile();
  const { DATABASE_URL } = loadEnv();
  const { DATABASE_ADMIN_URL } = parseMigrationEnv(process.env);
  const admin = new pg.Client({ connectionString: DATABASE_ADMIN_URL });
  const db = createDatabase(DATABASE_URL, logger);
  const queue = await startIngestQueue(DATABASE_URL, logger);
  try {
    await admin.connect();
    const documents = await queueReindex({ admin, db, queue }, values.user);
    logger.info({ documents }, 'queued documents to be processed again');
  } finally {
    await queue.stop();
    await db.close();
    await admin.end();
  }
} catch (err) {
  logger.fatal({ err }, 'could not queue the documents');
  process.exitCode = 1;
}
