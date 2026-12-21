import type { Request, RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import { HttpError } from '../lib/http-error.js';

/** Counts requests per key in memory, which is enough while the API is a single process. */
export function rateLimitBy(perMinute: number, key: (req: Request) => string): RequestHandler {
  return rateLimit({
    windowMs: 60_000,
    limit: perMinute,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: key,
    handler: () => {
      throw new HttpError(429, 'rate_limited', 'Too many attempts. Try again in a minute.');
    },
  });
}
