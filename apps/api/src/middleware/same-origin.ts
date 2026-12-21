import type { RequestHandler } from 'express';
import { HttpError } from '../lib/http-error.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Blocks cross-site request forgery: anything that changes data must come from the web app. */
export function sameOrigin(webOrigin: string): RequestHandler {
  return (req, _res, next) => {
    if (!SAFE_METHODS.has(req.method) && req.headers.origin !== webOrigin) {
      throw new HttpError(403, 'forbidden_origin', 'This request came from an unknown site');
    }
    next();
  };
}
