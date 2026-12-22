import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import express, { type Response } from 'express';
import { expect, it } from 'vitest';
import { openEventStream } from '../../src/lib/event-stream.js';

it('notices a client that left before the stream was opened', async () => {
  const app = express();
  const arrived = new Promise<Response>((resolve) => app.get('/', (_req, res) => resolve(res)));
  const server = app.listen(0);
  await once(server, 'listening');

  const client = new AbortController();
  const { port } = server.address() as AddressInfo;
  const request = fetch(`http://localhost:${port}`, { signal: client.signal });
  const res = await arrived;
  client.abort();
  await expect(request).rejects.toThrow();
  if (!res.closed) await once(res, 'close');

  expect(openEventStream(res).signal.aborted).toBe(true);
  server.close();
});
