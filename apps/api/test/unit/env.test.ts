import { describe, expect, it } from 'vitest';
import { parseEnv } from '../../src/config/env.js';

const DATABASE_URL = 'postgresql://doculens_app:secret@localhost:5440/doculens';

describe('parseEnv', () => {
  it('applies defaults and strips a trailing slash from the origin', () => {
    expect(parseEnv({ DATABASE_URL, WEB_ORIGIN: 'http://localhost:3000/' })).toEqual({
      DATABASE_URL,
      PORT: 4000,
      LOG_LEVEL: 'info',
      TRUST_PROXY_HOPS: 1,
      WEB_ORIGIN: 'http://localhost:3000',
    });
  });

  it('names the variable that is missing', () => {
    expect(() => parseEnv({ DATABASE_URL })).toThrow(/WEB_ORIGIN/);
  });
});
