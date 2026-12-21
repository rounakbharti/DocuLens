import type { CookieOptions, Request, Response } from 'express';
import { parseCookie } from 'cookie';
import { SESSION_LIFETIME } from './sessions.js';

const COOKIE_NAME = 'dl_session';

export type SessionCookie = ReturnType<typeof createSessionCookie>;

export function createSessionCookie(webOrigin: string) {
  const options: CookieOptions = {
    httpOnly: true,
    sameSite: 'lax',
    secure: webOrigin.startsWith('https:'),
    path: '/',
  };

  return {
    read: (req: Request) => parseCookie(req.headers.cookie ?? '')[COOKIE_NAME],
    set: (res: Response, token: string) =>
      res.cookie(COOKIE_NAME, token, { ...options, maxAge: SESSION_LIFETIME }),
    clear: (res: Response) => res.clearCookie(COOKIE_NAME, options),
  };
}
