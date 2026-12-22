import { ApiError, HealthResponse } from '@doculens/shared';
import { DrizzleQueryError } from 'drizzle-orm';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { createDatabase } from '../../src/db/client.js';
import { createLogger } from '../../src/lib/logger.js';
import { fakeAi } from '../fixtures/ai.js';
import { unusedQueue } from '../fixtures/queue.js';

const WEB_ORIGIN = 'http://localhost:3000';

let logs = '';
const logger = createLogger('trace', {
  write: (line: string) => {
    logs += line;
  },
});
// Only asked whether it is there, and the pool never connects.
let ping = () => Promise.resolve();
const db = {
  ...createDatabase('postgresql://localhost/unused', logger),
  ping: () => ping(),
};
const app = createApp({
  env: { WEB_ORIGIN, TRUST_PROXY_HOPS: 1 },
  logger,
  db,
  queue: unusedQueue,
  ai: fakeAi,
});

beforeEach(() => {
  logs = '';
  ping = () => Promise.resolve();
});

describe('GET /health', () => {
  it('reports ok', async () => {
    const res = await request(app).get('/health');

    expect(res.status).toBe(200);
    expect(HealthResponse.parse(res.body)).toEqual({ status: 'ok' });
  });

  it('says so when the database is gone', async () => {
    ping = () => Promise.reject(new Error('connection refused'));
    const res = await request(app).get('/health');

    expect(res.status).toBe(503);
    expect(HealthResponse.parse(res.body)).toEqual({ status: 'unavailable' });
    expect(logs).toContain('connection refused');
  });

  it('sets security headers and allows the web origin', async () => {
    const res = await request(app).get('/health');

    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['access-control-allow-origin']).toBe(WEB_ORIGIN);
  });
});

describe('error handling', () => {
  it('returns a typed 404 for unknown routes', async () => {
    const res = await request(app).get('/nope');

    expect(res.status).toBe(404);
    expect(ApiError.parse(res.body).error.code).toBe('not_found');
  });

  it('rejects malformed json', async () => {
    const res = await request(app)
      .post('/health')
      .set('Origin', WEB_ORIGIN)
      .set('Content-Type', 'application/json')
      .send('{"broken"');

    expect(res.status).toBe(400);
    expect(ApiError.parse(res.body).error.code).toBe('bad_request');
  });

  it('rejects oversized bodies', async () => {
    const res = await request(app)
      .post('/health')
      .set('Origin', WEB_ORIGIN)
      .send({ text: 'a'.repeat(200_000) });

    expect(res.status).toBe(413);
    expect(ApiError.parse(res.body).error.code).toBe('payload_too_large');
  });
});

describe('request logging', () => {
  it('keeps bodies, query strings and cookies out of the logs', async () => {
    await request(app)
      .post('/health?q=secret-query')
      .set('Origin', WEB_ORIGIN)
      .set('Content-Type', 'application/json')
      .set('Cookie', 'sid=secret-cookie')
      .send('secret-body');

    expect(logs).toContain('"path":"/health"');
    expect(logs).not.toContain('secret');
  });

  it('gives every request an id of its own and logs it', async () => {
    const res = await request(app).get('/health').set('X-Request-Id', 'made-up');

    const id = res.headers['x-request-id'];
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(logs).toContain(`"req":{"id":"${id}"`);
    expect(logs).not.toContain('made-up');
  });

  it('keeps query parameters out of logged database errors', () => {
    const err = new DrizzleQueryError('select $1', ['secret-param'], new Error('timed out'));
    logger.error({ err }, 'failed');

    expect(logs).toContain('timed out');
    expect(logs).toContain('select $1');
    expect(logs).not.toContain('secret');
  });
});
