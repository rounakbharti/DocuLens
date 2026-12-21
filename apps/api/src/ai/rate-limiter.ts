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

/** Holds requests back so that no 60 seconds contain more than the limit. First come, first served. */
export class RateLimiter {
  private uses: Use[] = [];
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly limit: RateLimit) {}

  /** Resolves when the request may be sent. Set `tokens` on the result once the real count is known. */
  acquire(tokens: number, signal?: AbortSignal): Promise<Use> {
    const turn = this.queue.then(() => this.waitForRoom(tokens, signal));
    this.queue = turn.catch(() => {});
    return turn;
  }

  private async waitForRoom(tokens: number, signal?: AbortSignal): Promise<Use> {
    for (;;) {
      signal?.throwIfAborted();
      const now = Date.now();
      this.uses = this.uses.filter((use) => use.at > now - WINDOW_MS);
      const [oldest] = this.uses;
      const used = this.uses.reduce((sum, use) => sum + use.tokens, 0);
      const fits =
        this.uses.length < this.limit.requestsPerMinute &&
        used + tokens <= this.limit.tokensPerMinute;
      // A request larger than the whole limit still gets its turn, on its own.
      if (fits || !oldest) {
        const use = { at: now, tokens };
        this.uses.push(use);
        return use;
      }
      await sleep(oldest.at + WINDOW_MS - now + 1, undefined, { signal });
    }
  }
}
