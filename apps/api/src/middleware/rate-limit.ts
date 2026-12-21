import type { Request, RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import { HttpError } from '../lib/http-error.js';

/** Counts requests per key in memory, which is enough while the API is a single process. */
export function rateLimitBy(
  limit: number,
  key: (req: Request) => string,
  { windowMs = 60_000, message = 'Too many attempts. Try again in a minute.' } = {},
): RequestHandler {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: key,
    handler: () => {
      throw new HttpError(429, 'rate_limited', message);
    },
  });
}
