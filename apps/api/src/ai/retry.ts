import { setTimeout as sleep } from 'node:timers/promises';

/** An AI service answered with an error status. Says nothing about what was sent. */
export class AiServiceError extends Error {
  constructor(
    service: string,
    readonly status: number,
  ) {
    super(`${service} responded with status ${status}`);
    this.name = 'AiServiceError';
  }
}

/** The free requests of a day are used up. Trying again only helps once there are new ones. */
export class QuotaExhausted extends Error {
  constructor(readonly resetsAt: Date) {
    super('The daily quota is used up');
    this.name = 'QuotaExhausted';
  }
}

/** Overload, rate limits, timeouts and network failures. Anything else would just fail again. */
export function isTemporary(err: unknown): boolean {
  if (err instanceof AiServiceError) return err.status === 429 || err.status >= 500;
  // fetch reports network failures as a TypeError.
  return err instanceof TypeError || (err instanceof Error && err.name === 'TimeoutError');
}

/** Why a request failed, for the logs. Only says what is certain not to repeat its content. */
export function reasonFor(err: unknown): string {
  if (err instanceof AiServiceError) return `status ${err.status}`;
  if (!(err instanceof Error)) return 'unknown';
  return err.name === 'TimeoutError' ? 'timeout' : err.name;
}

export interface RetryOptions {
  attempts: number;
  /** Longest wait before the first retry. Doubles each time, up to `maxDelayMs`. */
  delayMs: number;
  maxDelayMs: number;
  signal?: AbortSignal | undefined;
  /** Whether a request that got no answer in time is worth repeating. */
  retryTimeouts?: boolean;
}

export async function retry<T>(
  fn: () => Promise<T>,
  { attempts, delayMs, maxDelayMs, signal, retryTimeouts = true }: RetryOptions,
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    signal?.throwIfAborted();
    try {
      return await fn();
    } catch (err) {
      if (attempt >= attempts || !isTemporary(err)) throw err;
      if (!retryTimeouts && err instanceof Error && err.name === 'TimeoutError') throw err;
      const longest = Math.min(maxDelayMs, delayMs * 2 ** (attempt - 1));
      // Jitter, so that requests that failed together don't come back together.
      await sleep(longest * (0.5 + Math.random() / 2), undefined, { signal });
    }
  }
}
