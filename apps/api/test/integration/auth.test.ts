import { randomUUID } from 'node:crypto';
import { ApiError, User } from '@doculens/shared';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { hashToken, SESSION_LIFETIME } from '../../src/auth/sessions.js';
import { sessions, users } from '../../src/db/schema.js';
import { createLogger } from '../../src/lib/logger.js';
import { fakeAi } from '../fixtures/ai.js';
import { unusedQueue } from '../fixtures/queue.js';
import { connect } from './helpers.js';

const WEB_ORIGIN = 'http://localhost:3000';
const DAY = 24 * 60 * 60 * 1000;
const password = 'correct horse battery';

const db = connect();
const buildApp = (authAttemptsPerMinute = 1000, origin = WEB_ORIGIN) =>
  createApp({
    env: { WEB_ORIGIN: origin, TRUST_PROXY_HOPS: 1 },
    logger: createLogger('silent'),
    db,
    queue: unusedQueue,
    ai: fakeAi,
    limits: { authAttemptsPerMinute },
  });
const app = buildApp();

afterAll(() => db.close());

const newEmail = () => `${randomUUID()}@example.com`;

const post = (path: string, body: object = {}, target = app) =>
  request(target).post(path).set('Origin', WEB_ORIGIN).send(body);

const me = (cookie?: string) => {
  const req = request(app).get('/auth/me');
  return cookie ? req.set('Cookie', cookie) : req;
};

const setCookie = (res: request.Response) =>
  (res.headers['set-cookie'] as unknown as string[] | undefined)?.[0] ?? '';
const cookieFrom = (res: request.Response) => setCookie(res).split(';')[0] ?? '';
const tokenFrom = (cookie: string) => cookie.replace('dl_session=', '');

async function signUp() {
  const email = newEmail();
  const res = await post('/auth/signup', { email, password });
  expect(res.status).toBe(201);
  return { ...User.parse(res.body), cookie: cookieFrom(res) };
}

const setExpiry = (userId: string, expiresAt: Date) =>
  db.withUser(userId, (tx) => tx.update(sessions).set({ expiresAt }));

describe('sign-up', () => {
  it('creates an account and logs it in', async () => {
    const email = newEmail();
    const res = await post('/auth/signup', { email: ` ${email.toUpperCase()} `, password });

    expect(res.status).toBe(201);
    expect(User.parse(res.body).email).toBe(email);
    expect(res.body).not.toHaveProperty('passwordHash');
    expect((await me(cookieFrom(res))).body).toEqual(res.body);
  });

  it('stores only hashes of the password and the session token', async () => {
    const user = await signUp();
    const [stored] = await db.withUser(user.id, (tx) =>
      tx
        .select({ passwordHash: users.passwordHash, sessionId: sessions.id })
        .from(users)
        .innerJoin(sessions, eq(sessions.userId, users.id)),
    );

    expect(stored?.passwordHash).toMatch(/^\$argon2id\$/);
    expect(stored?.sessionId).toBe(hashToken(tokenFrom(user.cookie)));
  });

  it('rejects an email that is already registered, in any case', async () => {
    const { email } = await signUp();
    const res = await post('/auth/signup', { email: email.toUpperCase(), password });

    expect(res.status).toBe(409);
    expect(ApiError.parse(res.body).error.code).toBe('signup_failed');
    expect(setCookie(res)).toBe('');
  });

  it('explains which fields are invalid', async () => {
    const res = await post('/auth/signup', { email: 'nope', password: 'short' });

    expect(res.status).toBe(400);
    expect(ApiError.parse(res.body).error.fields).toEqual({
      email: 'Enter a valid email address',
      password: 'Use at least 10 characters',
    });
  });
});

describe('login', () => {
  it('sets a session cookie that scripts and other sites cannot use', async () => {
    const { email } = await signUp();
    const res = await post('/auth/login', { email, password });

    expect(res.status).toBe(200);
    const cookie = setCookie(res);
    expect(cookie).toMatch(/^dl_session=[\w-]{43};/);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Path=/');
    expect(cookie).toContain(`Max-Age=${SESSION_LIFETIME / 1000}`);
    expect(cookie).not.toContain('Secure');
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('marks the cookie as secure when the site uses https', async () => {
    const origin = 'https://doculens.example';
    const res = await request(buildApp(1000, origin))
      .post('/auth/signup')
      .set('Origin', origin)
      .send({ email: newEmail(), password });

    expect(setCookie(res)).toContain('Secure');
  });

  it('gives the same answer for a wrong password and an unknown email', async () => {
    const { email } = await signUp();
    const wrongPassword = await post('/auth/login', { email, password: 'not the password' });
    const unknownEmail = await post('/auth/login', { email: newEmail(), password });

    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(unknownEmail.body).toEqual(wrongPassword.body);
    expect(setCookie(wrongPassword)).toBe('');
  });

  it('replaces the session the browser already had', async () => {
    const { email, cookie } = await signUp();
    const res = await post('/auth/login', { email, password }).set('Cookie', cookie);

    expect(cookieFrom(res)).not.toBe(cookie);
    expect((await me(cookie)).status).toBe(401);
    expect((await me(cookieFrom(res))).status).toBe(200);
  });
});

describe('sessions', () => {
  it('requires a valid cookie', async () => {
    expect((await me()).status).toBe(401);
    expect((await me('dl_session=made-up')).status).toBe(401);
  });

  it('stops working after logout, even if the cookie was kept', async () => {
    const { cookie } = await signUp();
    const res = await post('/auth/logout').set('Cookie', cookie);

    expect(res.status).toBe(204);
    expect(setCookie(res)).toMatch(/^dl_session=;.*Expires=Thu, 01 Jan 1970/);
    expect((await me(cookie)).status).toBe(401);
  });

  it('stops working once expired', async () => {
    const user = await signUp();
    await setExpiry(user.id, new Date(Date.now() - 1000));

    expect((await me(user.cookie)).status).toBe(401);
  });

  it('is extended when less than half its lifetime is left', async () => {
    const user = await signUp();
    expect(setCookie(await me(user.cookie))).toBe('');

    await setExpiry(user.id, new Date(Date.now() + 14 * DAY));
    expect(cookieFrom(await me(user.cookie))).toBe(user.cookie);

    const session = await db.findSession(hashToken(tokenFrom(user.cookie)));
    expect(session?.expiresAt.getTime()).toBeGreaterThan(Date.now() + 29 * DAY);
  });
});

describe('cross-site requests', () => {
  it.each([['https://evil.example'], ['null'], [undefined]])(
    'blocks a post with origin %s',
    async (origin) => {
      const { cookie } = await signUp();
      const req = request(app).post('/auth/logout').set('Cookie', cookie);
      const res = await (origin ? req.set('Origin', origin) : req);

      expect(res.status).toBe(403);
      expect((await me(cookie)).status).toBe(200);
    },
  );
});

describe('rate limiting', () => {
  const attempt = (target: typeof app, address: string, email: string) =>
    post('/auth/login', { email, password: 'guess' }, target).set('X-Forwarded-For', address);

  it('limits attempts from one address across emails', async () => {
    const limited = buildApp(2);
    expect((await attempt(limited, '203.0.113.1', newEmail())).status).toBe(401);
    expect((await attempt(limited, '203.0.113.1', newEmail())).status).toBe(401);

    const blocked = await attempt(limited, '203.0.113.1', newEmail());
    expect(blocked.status).toBe(429);
    expect(ApiError.parse(blocked.body).error.code).toBe('rate_limited');
    expect(blocked.headers['retry-after']).toBeDefined();

    expect((await attempt(limited, '203.0.113.2', newEmail())).status).toBe(401);
  });

  it('limits attempts on one email across addresses', async () => {
    const limited = buildApp(2);
    const email = newEmail();
    expect((await attempt(limited, '203.0.113.1', email)).status).toBe(401);
    expect((await attempt(limited, '203.0.113.2', email.toUpperCase())).status).toBe(401);
    expect((await attempt(limited, '203.0.113.3', email)).status).toBe(429);
  });
});
