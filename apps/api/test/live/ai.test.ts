import { describe, expect, it } from 'vitest';
import { createGemini } from '../../src/ai/gemini.js';
import { createVoyage } from '../../src/ai/voyage.js';
import { loadEnv } from '../../src/config/env.js';
import { summarise } from '../../src/ingestion/summary.js';
import { makePdf } from '../fixtures/files.js';

// Calls the real services with the keys from .env, so it only runs through `pnpm test:live`.
const env = loadEnv();
const voyage = createVoyage({
  apiKey: env.VOYAGE_API_KEY,
  rerankModel: env.VOYAGE_RERANK_MODEL,
  rateLimit: {
    requestsPerMinute: env.VOYAGE_REQUESTS_PER_MINUTE,
    tokensPerMinute: env.VOYAGE_TOKENS_PER_MINUTE,
  },
});
const gemini = createGemini({
  apiKey: env.GEMINI_API_KEY,
  model: env.GEMINI_MODEL,
  fallbackModel: env.GEMINI_FALLBACK_MODEL,
  requestsPerMinute: env.GEMINI_REQUESTS_PER_MINUTE,
});

const passages = ['The rent is due on the first of each month.', 'Cats sleep most of the day.'];
const dot = (a: number[], b: number[]) => a.reduce((sum, value, i) => sum + value * (b[i] ?? 0), 0);

describe('live services', { timeout: 300_000 }, () => {
  it('Voyage places a question close to the passage that answers it', async () => {
    const [rent = [], cats = []] = await voyage.embedDocuments(passages);
    const question = await voyage.embedQuery('When do I have to pay rent?');
    expect(dot(question, rent)).toBeGreaterThan(dot(question, cats));
  });

  it('Voyage ranks the passage that answers the question first', async () => {
    const [best] = await voyage.rerank('When do I have to pay rent?', passages, 1);
    expect(best?.index).toBe(0);
  });

  it('Gemini summarises a document', async () => {
    const { summary, suggestedQuestions } = await summarise(gemini, 'Lease', passages[0] ?? '', {});
    expect(summary).toMatch(/rent/i);
    expect(suggestedQuestions.length).toBeGreaterThan(0);
  });

  it('Gemini reads the pages it is asked for', async () => {
    const pdf = makePdf(['The first page', 'The rent is 1,250 dollars', 'The last page']);
    const pages = await gemini.extractPdfPages(pdf, [2]);
    expect([...pages.keys()]).toEqual([2]);
    expect(pages.get(2)).toContain('1,250');
  });
});
