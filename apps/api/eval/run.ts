import { mkdir, writeFile } from 'node:fs/promises';
import { env as processEnv, exit, stdout } from 'node:process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import pg from 'pg';
import { createGemini } from '../src/ai/gemini.js';
import { RateLimiter } from '../src/ai/rate-limiter.js';
import { createVoyage } from '../src/ai/voyage.js';
import { loadEnv, parseMigrationEnv } from '../src/config/env.js';
import { createDatabase } from '../src/db/client.js';
import { runMigrations } from '../src/db/migrations.js';
import { MAX_TOKENS, OVERLAP_TOKENS, TARGET_TOKENS } from '../src/ingestion/chunker.js';
import { createLogger } from '../src/lib/logger.js';
import { RETRIEVAL } from '../src/rag/retrieve.js';
import { QuotaUsedUp } from './cached-ai.js';
import { evaluate } from './evaluate.js';
import { loadGolden } from './golden.js';
import { report } from './report.js';

// Measures the quality of the answers with the real AI services. See README.md.

const DATABASE = 'doculens_eval';
/** Any number will do, as long as nothing else on the server locks the same one. */
const LOCK = 7_340_112;

const { values } = parseArgs({
  // pnpm passes its own separator along.
  args: process.argv.slice(2).filter((arg) => arg !== '--'),
  options: {
    model: { type: 'string' },
    only: { type: 'string' },
    save: { type: 'string', default: 'latest' },
    // Asks the language model everything again, to see how much its answers vary.
    sample: { type: 'string', default: '1' },
    'no-rerank': { type: 'boolean', default: false },
  },
});

const say = (message: string) => void stdout.write(`${message}\n`);

/** The same server, but a database of its own that starts out empty every time. */
async function resetDatabase(admin: pg.Client, adminUrl: string, appUrl: string): Promise<string> {
  // Held until the connection closes. A second run would empty the database under the first one.
  const { rows } = await admin.query<{ free: boolean }>('select pg_try_advisory_lock($1) as free', [
    LOCK,
  ]);
  if (!rows[0]?.free) throw new Error('Another evaluation is still running');
  await admin.query(`drop database if exists ${DATABASE} with (force)`);
  await admin.query(`create database ${DATABASE}`);
  const inDatabase = (url: string) => {
    const result = new URL(url);
    result.pathname = DATABASE;
    return result.href;
  };
  await runMigrations({ adminUrl: inDatabase(adminUrl), appUrl: inDatabase(appUrl) });
  return inDatabase(appUrl);
}

const env = loadEnv();
const { DATABASE_ADMIN_URL } = parseMigrationEnv(processEnv);
// The larger model has a small daily quota without billing, and the app falls back to this one.
const model = values.model ?? env.GEMINI_FALLBACK_MODEL;

const only = values.only?.split(',');
const golden = (await loadGolden()).filter(
  ({ id, category }) => !only || only.includes(id) || only.includes(category),
);
if (golden.length === 0) throw new Error('No question has this id or category');

const logger = createLogger('error');
const admin = new pg.Client({ connectionString: DATABASE_ADMIN_URL });
await admin.connect();
const db = createDatabase(await resetDatabase(admin, DATABASE_ADMIN_URL, env.DATABASE_URL), logger);
const voyage = createVoyage({
  apiKey: env.VOYAGE_API_KEY,
  rerankModel: env.VOYAGE_RERANK_MODEL,
  rateLimit: {
    requestsPerMinute: env.VOYAGE_REQUESTS_PER_MINUTE,
    tokensPerMinute: env.VOYAGE_TOKENS_PER_MINUTE,
  },
});

try {
  const { results, summary, sent } = await evaluate({
    db,
    logger,
    gateThreshold: env.GATE_THRESHOLD,
    ai: {
      embedder: voyage,
      reranker: voyage,
      llm: createGemini({
        apiKey: env.GEMINI_API_KEY,
        // Without a second model, it is certain which one gave the answers.
        model,
        fallbackModel: model,
        requestsPerMinute: Infinity,
      }),
      llmLimiter: new RateLimiter({
        requestsPerMinute: env.GEMINI_REQUESTS_PER_MINUTE,
        tokensPerMinute: Infinity,
      }),
      models: {
        llm: values.sample === '1' ? model : `${model}#${values.sample}`,
        reranker: env.VOYAGE_RERANK_MODEL,
      },
      directory: fileURLToPath(new URL('.cache', import.meta.url)),
    },
    golden,
    rerank: !values['no-rerank'],
    onProgress: say,
  });

  const settings = {
    'Language model': model,
    Reranker: values['no-rerank'] ? 'none' : env.VOYAGE_RERANK_MODEL,
    'Passage size, tokens': `${TARGET_TOKENS}, at most ${MAX_TOKENS}, ${OVERLAP_TOKENS} repeated`,
    'Candidates per search': RETRIEVAL.candidates,
    'Passages reranked': RETRIEVAL.reranked,
    'Passages given to the model': `${RETRIEVAL.sources}, at most ${RETRIEVAL.perDocument} per document`,
    'Relevance threshold': env.GATE_THRESHOLD,
  };
  const markdown = report(summary, results, settings);
  say(`\n${markdown}`);
  say(`Sent ${sent.gemini} requests to Gemini and ${sent.voyage} to Voyage.`);
  if (!only) {
    const directory = new URL('results/', import.meta.url);
    await mkdir(directory, { recursive: true });
    await writeFile(new URL(`${values.save}.md`, directory), markdown);
    await writeFile(
      new URL(`${values.save}.json`, directory),
      `${JSON.stringify({ settings, summary, results }, null, 2)}\n`,
    );
    say(`Saved as eval/results/${values.save}.md and .json.`);
  }
} catch (err) {
  if (!(err instanceof QuotaUsedUp)) throw err;
  say(`\n${err.message}. Run it again later, it will go on from here.`);
  exit(1);
} finally {
  await db.close();
  await admin.end();
}
