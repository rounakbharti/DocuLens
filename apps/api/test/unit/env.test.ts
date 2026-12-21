import { describe, expect, it } from 'vitest';
import { parseEnv } from '../../src/config/env.js';

describe('parseEnv', () => {
  it('applies defaults and strips a trailing slash from the origin', () => {
    expect(parseEnv({ WEB_ORIGIN: 'http://localhost:3000/' })).toEqual({
      PORT: 4000,
      LOG_LEVEL: 'info',
      WEB_ORIGIN: 'http://localhost:3000',
    });
  });

  it('names the variable that is missing', () => {
    expect(() => parseEnv({})).toThrow(/WEB_ORIGIN/);
  });
});
