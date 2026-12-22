import { Usage } from '@doculens/shared';
import request from 'supertest';
import { afterAll, beforeEach, expect, inject, it, vi } from 'vitest';
import pg from 'pg';
import { quotaDay } from '../../src/ai/quota-day.js';
import { trackUsage } from '../../src/ai/usage.js';
import { createApp } from '../../src/app.js';
import { createLogger } from '../../src/lib/logger.js';
import { fakeAi } from '../fixtures/ai.js';
import { unusedQueue } from '../fixtures/queue.js';
import { connect, seedUser } from './helpers.js';

const db = connect();
const logger = createLogger('silent');
const app = createApp({
  env: { WEB_ORIGIN: 'http://localhost:3000', TRUST_PROXY_HOPS: 1 },
  logger,
  db,
  queue: unusedQueue,
  ai: fakeAi,
});

beforeEach(async () => {
  const admin = new pg.Client({ connectionString: inject('adminUrl') });
  await admin.connect();
  await admin.query('delete from ai_usage');
  await admin.end();
});
afterAll(() => db.close());

it('counts the requests of today and says when the quota is used up', async () => {
  const { cookie } = await seedUser(db);
  const read = async () =>
    Usage.parse((await request(app).get('/usage').set('Cookie', cookie)).body).services;
  expect(await read()).toEqual([]);

  const track = trackUsage(db, logger);
  track({ service: 'main', ms: 5, inputTokens: 10 });
  track({ service: 'main', ms: 5, error: 'failed' });
  track({ service: 'voyage', ms: 5 });
  await db.countAiRequest('2020-01-01', 'main', false);
  await vi.waitFor(async () => {
    expect(await read()).toEqual([
      { service: 'main', requests: 2, usedUp: false },
      { service: 'voyage', requests: 1, usedUp: false },
    ]);
  });

  await db.countAiRequest(quotaDay(), 'main', true);
  expect((await read())[0]).toEqual({ service: 'main', requests: 2, usedUp: true });
});

it('is only for users who are logged in', async () => {
  expect((await request(app).get('/usage')).status).toBe(401);
});
