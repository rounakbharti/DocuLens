import { setTimeout as sleep } from 'node:timers/promises';

const WINDOW_MS = 60_000;

export interface RateLimit {
  requestsPerMinute: number;
  tokensPerMinute: number;
}

interface Use {
  at: number;
  tokens: number;
}

/** There is no room for the request in the time it can wait. */
export class RateLimitBusy extends Error {
  override readonly name = 'RateLimitBusy';
}

export interface AcquireOptions {
  signal?: AbortSignal | undefined;
  /** Someone is waiting, so don't queue behind requests that are not urgent. */
  urgent?: boolean;
  /** Fail with RateLimitBusy instead of waiting longer than this. */
  maxWaitMs?: number;
}

/**
 * Holds requests back so that no 60 seconds contain more than the limit. Requests that are not
 * urgent go first come, first served, and leave one request a minute for urgent ones.
 */
export class RateLimiter {
  private uses: Use[] = [];
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly limit: RateLimit) {}

  /** Resolves when the request may be sent. Set `tokens` on the result once the real count is known. */
  acquire(tokens: number, options: AcquireOptions = {}): Promise<Use> {
    if (options.urgent) return this.waitForRoom(tokens, options);
    const turn = this.queue.then(() => this.waitForRoom(tokens, options));
    this.queue = turn.catch(() => {});
    return turn;
  }

  private async waitForRoom(
    tokens: number,
    { signal, urgent = false, maxWaitMs = Infinity }: AcquireOptions,
  ): Promise<Use> {
    const { requestsPerMinute, tokensPerMinute } = this.limit;
    const maxRequests = urgent ? requestsPerMinute : Math.max(1, requestsPerMinute - 1);
    const deadline = Date.now() + maxWaitMs;
    for (;;) {
      signal?.throwIfAborted();
      const now = Date.now();
      this.uses = this.uses.filter((use) => use.at > now - WINDOW_MS);
      const [oldest] = this.uses;
      const used = this.uses.reduce((sum, use) => sum + use.tokens, 0);
      const fits = this.uses.length < maxRequests && used + tokens <= tokensPerMinute;
      // A request larger than the whole limit still gets its turn, on its own.
      if (fits || !oldest) {
        const use = { at: now, tokens };
        this.uses.push(use);
        return use;
      }
      const changesAt = oldest.at + WINDOW_MS + 1;
      if (changesAt > deadline) throw new RateLimitBusy('No room within the rate limit');
      await sleep(changesAt - now, undefined, { signal });
    }
  }
}
