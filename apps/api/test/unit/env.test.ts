import { describe, expect, it } from 'vitest';
import { parseEnv } from '../../src/config/env.js';

const DATABASE_URL = 'postgresql://doculens_app:secret@localhost:5440/doculens';
const required = { DATABASE_URL, GEMINI_API_KEY: 'gemini', VOYAGE_API_KEY: 'voyage' };

describe('parseEnv', () => {
  it('applies defaults and strips a trailing slash from the origin', () => {
    expect(parseEnv({ ...required, WEB_ORIGIN: 'http://localhost:3000/' })).toEqual({
      ...required,
      PORT: 4000,
      LOG_LEVEL: 'info',
      GATE_THRESHOLD: 0.35,
      TRUST_PROXY_HOPS: 1,
      WEB_ORIGIN: 'http://localhost:3000',
      GEMINI_MODEL: 'gemini-3.7-flash',
      GEMINI_FALLBACK_MODEL: 'gemini-3.5-flash-lite',
      GEMINI_REQUESTS_PER_MINUTE: 10,
      VOYAGE_RERANK_MODEL: 'rerank-3',
      VOYAGE_REQUESTS_PER_MINUTE: 3,
      VOYAGE_TOKENS_PER_MINUTE: 10_000,
    });
  });

  it('names the variables that are missing', () => {
    expect(() => parseEnv({ DATABASE_URL })).toThrow(/VOYAGE_API_KEY[^]*WEB_ORIGIN/);
  });
});
