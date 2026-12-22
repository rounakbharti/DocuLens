import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { AiServiceError } from '../../src/ai/retry.js';
import type { Llm } from '../../src/ai/types.js';
import type { Database } from '../../src/db/client.js';
import { createLogger } from '../../src/lib/logger.js';
import { evaluate } from '../../eval/evaluate.js';
import { loadGolden } from '../../eval/golden.js';
import { report } from '../../eval/report.js';
import { fakeAi, fakeLlm, fakeSummary } from '../fixtures/ai.js';
import { connect } from './helpers.js';

// Runs the whole evaluation with stand-ins for the AI services. Their answers are poor, so this
// checks that it runs and measures, not how good the results are.

let db: Database;
let directory: string;

beforeAll(async () => {
  db = connect();
  directory = await mkdtemp(join(tmpdir(), 'doculens-eval-'));
});

afterAll(async () => {
  await db.close();
  await rm(directory, { recursive: true });
});

const llm = fakeLlm({
  readPage: () => 'A monthly pass for zones 1 and 2 costs $99.00.',
  // For the summaries, the follow-up questions and the grades.
  json: { ...fakeSummary, question: 'How long is the deposit kept?', correct: true, reason: '-' },
});
const run = async (language: Llm = llm) =>
  evaluate({
    db,
    logger: createLogger('silent'),
    gateThreshold: fakeAi.gateThreshold,
    ai: { ...fakeAi, llm: language, models: { llm: 'fake', reranker: 'fake' }, directory },
    golden: await loadGolden(),
  });

it('asks every question, and answers from the cache the second time', async () => {
  const golden = await loadGolden();
  const first = await run();
  expect(first.results.map(({ id }) => id)).toEqual(golden.map(({ id }) => id));
  expect(first.results.every(({ status }) => /^(answered|abstained)$/.test(status))).toBe(true);
  expect(first.sent.gemini).toBeGreaterThan(golden.length / 2);

  // These don't depend on how good the model is.
  expect(first.summary.outdated).toBe(0);
  const others = first.results.filter(({ id }) => /^other-user-(rent|room|hens)$/.test(id));
  expect(others.map(({ problems }) => problems.join())).not.toContain(
    expect.stringContaining('must not say'),
  );
  expect(report(first.summary, first.results, {})).toContain('## By category');

  const second = await run();
  expect(second.sent.gemini).toBe(0);
  // Many passages are equally far from a question for the stand-in, so a few others may be ranked.
  expect(second.sent.voyage).toBeLessThan(5);
  expect(second.results.map(({ answer }) => answer)).toEqual(
    first.results.map(({ answer }) => answer),
  );
}, 120_000);

it('stops when a service fails for good', async () => {
  const broken: Llm = {
    ...llm,
    // eslint-disable-next-line require-yield
    async *streamText() {
      throw new AiServiceError('Gemini', 400);
    },
  };
  await rm(join(directory, 'stream'), { recursive: true });
  await expect(run(broken)).rejects.toThrow('Gemini responded with status 400');
}, 120_000);
