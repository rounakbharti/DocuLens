import type { HealthResponse } from '@doculens/shared';
import { Router } from 'express';
import type { Database } from '../db/client.js';
import { withTimeLimit } from '../lib/time-limit.js';

const DATABASE_TIMEOUT_MS = 2_000;

/** Says whether the API can do its work, for whoever watches over it. */
export function healthRouter(db: Pick<Database, 'ping'>): Router {
  const router = Router();
  router.get('/health', async (req, res) => {
    let status: HealthResponse['status'] = 'ok';
    try {
      await withTimeLimit(db.ping(), DATABASE_TIMEOUT_MS, () => new Error('No reply in time'));
    } catch (err) {
      req.log.error({ err }, 'the database is not available');
      status = 'unavailable';
    }
    const body: HealthResponse = { status };
    res.status(status === 'ok' ? 200 : 503).json(body);
  });
  return router;
}
