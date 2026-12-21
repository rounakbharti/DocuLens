import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { createSessionCookie } from './auth/session-cookie.js';
import type { Env } from './config/env.js';
import type { Database } from './db/client.js';
import { requestLogger, type Logger } from './lib/logger.js';
import { errorHandler, notFoundHandler } from './middleware/error-handler.js';
import { sameOrigin } from './middleware/same-origin.js';
import { authRouter } from './routes/auth.js';
import { healthRouter } from './routes/health.js';

interface AppDeps {
  env: Pick<Env, 'WEB_ORIGIN' | 'TRUST_PROXY_HOPS'>;
  logger: Logger;
  db: Database;
  authAttemptsPerMinute?: number;
}

export function createApp({ env, logger, db, authAttemptsPerMinute = 10 }: AppDeps): Express {
  const app = express();
  app.set('trust proxy', env.TRUST_PROXY_HOPS);

  const cookie = createSessionCookie(env.WEB_ORIGIN);

  app.use(requestLogger(logger));
  app.use(helmet());
  app.use(cors({ origin: env.WEB_ORIGIN, credentials: true }));
  app.use(sameOrigin(env.WEB_ORIGIN));
  app.use(express.json({ limit: '100kb' }));

  app.use(healthRouter);
  app.use('/auth', authRouter({ db, cookie, attemptsPerMinute: authAttemptsPerMinute }));

  app.use(notFoundHandler);
  app.use(errorHandler(logger));

  return app;
}
