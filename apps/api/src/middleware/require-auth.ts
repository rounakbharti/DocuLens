import type { Request, RequestHandler } from 'express';
import type { SessionCookie } from '../auth/session-cookie.js';
import { resumeSession } from '../auth/sessions.js';
import type { Database } from '../db/client.js';
import { HttpError } from '../lib/http-error.js';

declare global {
  namespace Express {
    interface Request {
      user?: { id: string };
    }
  }
}

const notLoggedIn = () => new HttpError(401, 'unauthenticated', 'Log in to continue');

/** Sets req.user from the session cookie, or responds with 401. */
export function requireAuth(db: Database, cookie: SessionCookie): RequestHandler {
  return async (req, res, next) => {
    const token = cookie.read(req);
    if (!token) throw notLoggedIn();

    const session = await resumeSession(db, token);
    if (!session) {
      cookie.clear(res);
      throw notLoggedIn();
    }
    if (session.renewed) cookie.set(res, token);

    req.user = { id: session.userId };
    next();
  };
}

/** The id to pass to withUser in handlers behind requireAuth. */
export function currentUserId(req: Request): string {
  if (!req.user) throw notLoggedIn();
  return req.user.id;
}
