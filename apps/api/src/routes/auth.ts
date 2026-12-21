import { randomUUID } from 'node:crypto';
import { LoginRequest, SignupRequest, type User } from '@doculens/shared';
import { DrizzleQueryError } from 'drizzle-orm';
import { Router, type Request, type RequestHandler } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import pg from 'pg';
import { hashPassword, verifyPassword } from '../auth/passwords.js';
import type { SessionCookie } from '../auth/session-cookie.js';
import { createSession, endSession } from '../auth/sessions.js';
import type { Database } from '../db/client.js';
import { users } from '../db/schema.js';
import { HttpError } from '../lib/http-error.js';
import { parseBody } from '../lib/validate.js';
import { currentUserId, requireAuth } from '../middleware/require-auth.js';

interface AuthDeps {
  db: Database;
  cookie: SessionCookie;
  /** Sign-up and login attempts allowed per minute, for each address and for each email. */
  attemptsPerMinute: number;
}

const UNIQUE_VIOLATION = '23505';

const isDuplicateEmail = (err: unknown) =>
  err instanceof DrizzleQueryError &&
  err.cause instanceof pg.DatabaseError &&
  err.cause.code === UNIQUE_VIOLATION;

export function authRouter({ db, cookie, attemptsPerMinute }: AuthDeps): Router {
  const router = Router();

  const limitBy = (keyGenerator: (req: Request) => string) =>
    rateLimit({
      windowMs: 60_000,
      limit: attemptsPerMinute,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      keyGenerator,
      handler: () => {
        throw new HttpError(429, 'rate_limited', 'Too many attempts. Try again in a minute.');
      },
    });
  const limitAddress = limitBy((req) => ipKeyGenerator(req.ip ?? ''));
  const limitEmail = limitBy((req) => (req.body as LoginRequest).email);

  const validate =
    (schema: typeof SignupRequest | typeof LoginRequest): RequestHandler =>
    (req, _res, next) => {
      req.body = parseBody(schema, req.body);
      next();
    };

  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  router.post('/signup', limitAddress, validate(SignupRequest), limitEmail, async (req, res) => {
    const { email, password } = req.body as SignupRequest;
    const id = randomUUID();
    const passwordHash = await hashPassword(password);

    let token: string;
    try {
      token = await db.withUser(id, async (tx) => {
        await tx.insert(users).values({ id, email, passwordHash });
        return createSession(tx, id);
      });
    } catch (err) {
      if (!isDuplicateEmail(err)) throw err;
      throw new HttpError(409, 'signup_failed', 'Could not create an account with that email');
    }

    cookie.set(res, token);
    const body: User = { id, email };
    res.status(201).json(body);
  });

  router.post('/login', limitAddress, validate(LoginRequest), limitEmail, async (req, res) => {
    const { email, password } = req.body as LoginRequest;
    const user = await db.findUserByEmail(email);
    const valid = await verifyPassword(user?.passwordHash, password);
    if (!user || !valid) {
      throw new HttpError(401, 'invalid_credentials', 'Invalid email or password');
    }

    const previous = cookie.read(req);
    if (previous) await endSession(db, previous);

    const token = await db.withUser(user.id, (tx) => createSession(tx, user.id));
    cookie.set(res, token);
    const body: User = { id: user.id, email };
    res.json(body);
  });

  router.post('/logout', async (req, res) => {
    const token = cookie.read(req);
    if (token) await endSession(db, token);
    cookie.clear(res);
    res.status(204).end();
  });

  router.get('/me', requireAuth(db, cookie), async (req, res) => {
    const [user] = await db.withUser(currentUserId(req), (tx) =>
      tx.select({ id: users.id, email: users.email }).from(users),
    );
    if (!user) throw new HttpError(401, 'unauthenticated', 'Log in to continue');
    const body: User = user;
    res.json(body);
  });

  return router;
}
