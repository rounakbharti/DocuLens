import type { Usage } from '@doculens/shared';
import { Router } from 'express';
import { nextQuotaDay, quotaDay } from '../ai/quota-day.js';
import type { SessionCookie } from '../auth/session-cookie.js';
import type { Database } from '../db/client.js';
import { requireAuth } from '../middleware/require-auth.js';

/** How much of the shared AI quota was used today. */
export function usageRouter(db: Database, cookie: SessionCookie): Router {
  const router = Router();
  router.get('/', requireAuth(db, cookie), async (_req, res) => {
    const now = new Date();
    const body: Usage = {
      resetsAt: nextQuotaDay(now).toISOString(),
      services: await db.getAiUsage(quotaDay(now)),
    };
    res.set('Cache-Control', 'private, no-store').json(body);
  });
  return router;
}
