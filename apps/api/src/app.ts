import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { createSessionCookie } from './auth/session-cookie.js';
import type { Env } from './config/env.js';
import { defaultLimits, type Limits } from './config/limits.js';
import type { Database } from './db/client.js';
import type { IngestQueue } from './ingestion/queue.js';
import { requestLogger, type Logger } from './lib/logger.js';
import { errorHandler, notFoundHandler } from './middleware/error-handler.js';
import { sameOrigin } from './middleware/same-origin.js';
import type { AnswerDeps } from './rag/answer.js';
import { authRouter } from './routes/auth.js';
import { conversationsRouter } from './routes/conversations.js';
import { documentsRouter } from './routes/documents.js';
import { healthRouter } from './routes/health.js';
import { usageRouter } from './routes/usage.js';

interface AppDeps {
  ai: Pick<AnswerDeps, 'embedder' | 'reranker' | 'llm' | 'gateThreshold'>;
  env: Pick<Env, 'WEB_ORIGIN' | 'TRUST_PROXY_HOPS'>;
  logger: Logger;
  db: Database;
  queue: IngestQueue;
  limits?: Partial<Limits>;
}

export function createApp({ env, logger, db, queue, ai, limits: overrides }: AppDeps): Express {
  const limits = { ...defaultLimits, ...overrides };
  const app = express();
  app.set('trust proxy', env.TRUST_PROXY_HOPS);

  const cookie = createSessionCookie(env.WEB_ORIGIN);

  app.use(requestLogger(logger));
  app.use(helmet());
  app.use(cors({ origin: env.WEB_ORIGIN, credentials: true }));
  app.use(sameOrigin(env.WEB_ORIGIN));
  app.use(express.json({ limit: '100kb' }));

  app.use(healthRouter(db));
  app.use(
    '/auth',
    authRouter({ db, cookie, queue, attemptsPerMinute: limits.authAttemptsPerMinute }),
  );
  app.use('/documents', documentsRouter({ db, cookie, queue, limits }));
  app.use('/usage', usageRouter(db, cookie));
  app.use('/conversations', conversationsRouter({ db, cookie, logger, limits, ...ai }));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
