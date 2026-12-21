import { env } from 'node:process';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { createApp } from '../src/app.js';
import { defaultLimits } from '../src/config/limits.js';
import { createDatabase } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrations.js';
import { startIngestQueue } from '../src/ingestion/queue.js';
import { createIngestWorker } from '../src/ingestion/worker.js';
import { createLogger } from '../src/lib/logger.js';
import { fakeAi, fakeLlm } from './fixtures/ai.js';

// The API for browser tests, on a throwaway database and without calling any AI service.
const container = await new PostgreSqlContainer('pgvector/pgvector:pg17').start();

const adminUrl = container.getConnectionUri();
const app = new URL(adminUrl);
app.username = 'doculens_app';
app.password = 'doculens_app';
await runMigrations({ adminUrl, appUrl: app.href });

const logger = createLogger('warn');
const ai = { ...fakeAi, llm: fakeLlm({ delayMs: 10 }) };
const db = createDatabase(app.href, logger);
const queue = await startIngestQueue(app.href, logger);
await queue.process(
  createIngestWorker({
    db,
    embedder: ai.embedder,
    llm: ai.llm,
    logger,
    maxCharacters: defaultLimits.charactersPerDocument,
    maxVisualPages: defaultLimits.visualPagesPerDocument,
  }),
);

createApp({
  env: { WEB_ORIGIN: env.WEB_ORIGIN ?? 'http://localhost:3000', TRUST_PROXY_HOPS: 1 },
  logger,
  db,
  queue,
  ai,
  // Every test signs up, and they all come from the same address.
  limits: { authAttemptsPerMinute: 1000 },
}).listen(Number(new URL(env.API_URL ?? 'http://localhost:4000').port));
