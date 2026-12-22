import type { Response } from 'express';

const HEARTBEAT_MS = 15_000;

export interface EventStream<T> {
  send(event: T): void;
  end(): void;
  /** Aborted when the client goes away before the stream has ended. */
  signal: AbortSignal;
}

/** Starts a response of server-sent events. */
export function openEventStream<T extends { type: string }>(res: Response): EventStream<T> {
  res.set({
    'Content-Type': 'text/event-stream; charset=utf-8',
    // no-transform stops the web server from compressing the stream, which would hold it back.
    'Cache-Control': 'private, no-store, no-transform',
    'X-Accel-Buffering': 'no',
  });
  res.flushHeaders();

  const aborted = new AbortController();
  // Keeps proxies from closing a connection that is quiet for a while.
  const heartbeat = setInterval(() => res.write(': waiting\n\n'), HEARTBEAT_MS);
  const handleClose = () => {
    clearInterval(heartbeat);
    if (!res.writableFinished) aborted.abort();
  };
  // The client may be gone already, and then there is no event to wait for.
  if (res.closed) handleClose();
  else res.on('close', handleClose);

  return {
    signal: aborted.signal,
    send(event) {
      if (aborted.signal.aborted) return;
      res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
    },
    end() {
      clearInterval(heartbeat);
      res.end();
    },
  };
}
