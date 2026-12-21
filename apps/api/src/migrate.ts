import { loadEnvFile, parseMigrationEnv } from './config/env.js';
import { runMigrations } from './db/migrations.js';
import { createLogger } from './lib/logger.js';

const logger = createLogger('info');

try {
  loadEnvFile();
  const env = parseMigrationEnv(process.env);
  await runMigrations({ adminUrl: env.DATABASE_ADMIN_URL, appUrl: env.DATABASE_URL });
  logger.info('database is up to date');
} catch (err) {
  logger.fatal({ err }, 'migration failed');
  process.exitCode = 1;
}
