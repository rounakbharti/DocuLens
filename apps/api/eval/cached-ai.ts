import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { z } from 'zod';
import { RateLimitBusy, type RateLimiter } from '../src/ai/rate-limiter.js';
import { AiServiceError, isTemporary, QuotaExhausted } from '../src/ai/retry.js';
import type { Embedder, Llm, Reranker } from '../src/ai/types.js';

// Keeps every reply of the AI services on disk, by what was asked. A run that was stopped goes on
// where it left off, and after a change only the requests that are different are sent again.

const BUSY_WAIT_MS = 5_000;
const LIMIT_WAIT_MS = 30_000;
const MAX_FAILURES = 5;

/** A service refused several times in a row, probably because the daily quota is used up. */
export class QuotaUsedUp extends Error {}

/** What the requests since the last reset would have taken without the cache and the pauses. */
export class Meter {
  private startedAt = Date.now();
  private pausedMs = 0;
  private replayedMs = 0;
  requests = { gemini: 0, voyage: 0 };
  /** Set once a service gives up, because the pipeline carries on without some of them. */
  failure: unknown;
  /** Requests that were really sent, over the whole run. */
  readonly sent = { gemini: 0, voyage: 0 };

  reset() {
    this.startedAt = Date.now();
    this.pausedMs = 0;
    this.replayedMs = 0;
    this.requests = { gemini: 0, voyage: 0 };
  }

  pause(ms: number) {
    this.pausedMs += ms;
  }

  replay(ms: number) {
    this.replayedMs += ms;
  }

  get elapsedMs() {
    return Math.round(Date.now() - this.startedAt - this.pausedMs + this.replayedMs);
  }
}

interface Reply<T> {
  value: T;
  ms: number;
}

interface Store {
  read<T>(key: unknown[]): Promise<Reply<T> | undefined>;
  write<T>(key: unknown[], reply: Reply<T>): Promise<void>;
}

function openStore(directory: string): Store {
  const pathOf = (key: unknown[]) => {
    const hash = createHash('sha256').update(JSON.stringify(key)).digest('hex');
    return join(directory, String(key[0]), `${hash}.json`);
  };
  return {
    async read<T>(key: unknown[]) {
      try {
        return JSON.parse(await readFile(pathOf(key), 'utf8')) as Reply<T>;
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
        throw err;
      }
    },
    async write(key, reply) {
      const path = pathOf(key);
      await mkdir(dirname(path), { recursive: true });
      // Renamed once complete, so that stopping the run can't leave half a file.
      await writeFile(`${path}.tmp`, JSON.stringify(reply));
      await rename(`${path}.tmp`, path);
    },
  };
}

export interface CachedAiOptions {
  embedder: Embedder;
  reranker: Reranker;
  llm: Llm;
  /** Replies are kept apart by model. */
  models: { llm: string; reranker: string };
  directory: string;
  /** Holds requests to the language model back, so that the pauses can be left out of the times. */
  llmLimiter?: RateLimiter;
  meter: Meter;
}

export function cacheAi(options: CachedAiOptions): {
  embedder: Embedder;
  reranker: Reranker;
  llm: Llm;
} {
  const { models, meter, llmLimiter } = options;
  const store = openStore(options.directory);

  /** Sends a request. Waits as long as it takes when the rate limit is reached. */
  async function send<T>(service: 'gemini' | 'voyage', request: () => Promise<T>) {
    if (meter.failure) throw meter.failure;
    for (let failures = 0; ;) {
      const pausedAt = Date.now();
      if (service === 'gemini') await llmLimiter?.acquire(0);
      const startedAt = Date.now();
      meter.pause(startedAt - pausedAt);
      try {
        const value = await request();
        meter.sent[service]++;
        return { value, ms: Date.now() - startedAt };
      } catch (err) {
        if (err instanceof QuotaExhausted) {
          meter.failure = new QuotaUsedUp(`The daily quota of ${service} is used up`);
          throw meter.failure;
        }
        const busy = err instanceof RateLimitBusy;
        // An unusable reply is for the pipeline to deal with.
        if (!busy && !isTemporary(err) && !(err instanceof AiServiceError)) throw err;
        if (!busy && (!isTemporary(err) || ++failures === MAX_FAILURES)) {
          meter.failure = isTemporary(err)
            ? new QuotaUsedUp(`${service} keeps refusing requests`, { cause: err })
            : err;
          throw meter.failure;
        }
        await sleep(busy ? BUSY_WAIT_MS : LIMIT_WAIT_MS);
        meter.pause(Date.now() - startedAt);
      }
    }
  }

  async function ask<T>(key: unknown[], request: () => Promise<T>): Promise<T> {
    meter.requests.gemini++;
    const known = await store.read<T>(key);
    if (known) {
      meter.replay(known.ms);
      return known.value;
    }
    const reply = await send('gemini', request);
    await store.write(key, reply);
    return reply.value;
  }

  const embedder: Embedder = {
    dimensions: options.embedder.dimensions,
    async embedDocuments(texts, callOptions) {
      const vectors = new Map<string, number[]>();
      for (const text of texts) {
        const known = await store.read<number[]>(['passage', text]);
        if (known) vectors.set(text, known.value);
      }
      const missing = [...new Set(texts)].filter((text) => !vectors.has(text));
      if (missing.length > 0) {
        meter.requests.voyage++;
        const { value } = await send('voyage', () => options.embedder.embedDocuments(missing));
        for (const [i, text] of missing.entries()) {
          vectors.set(text, value[i] ?? []);
          await store.write(['passage', text], { value: value[i], ms: 0 });
        }
      }
      await callOptions?.onProgress?.(texts.length);
      return texts.map((text) => vectors.get(text) ?? []);
    },
    async embedQuery(text) {
      meter.requests.voyage++;
      const key = ['query', text];
      const known = await store.read<number[]>(key);
      if (known) {
        meter.replay(known.ms);
        return known.value;
      }
      const reply = await send('voyage', () => options.embedder.embedQuery(text));
      await store.write(key, reply);
      return reply.value;
    },
  };

  const reranker: Reranker = {
    // Scores don't depend on the other passages, so each one is kept on its own. That also allows
    // sending them in parts when the rate limit has no room for all of them at once.
    async rerank(query, documents, topK) {
      meter.requests.voyage++;
      const keyOf = (text: string) => ['score', models.reranker, query, text];
      const scores = new Map<string, number>();
      let replayed = 0;
      for (const text of documents) {
        const known = await store.read<number>(keyOf(text));
        if (!known) continue;
        scores.set(text, known.value);
        replayed = Math.max(replayed, known.ms);
      }
      let missing = [...new Set(documents)].filter((text) => !scores.has(text));
      while (missing.length > 0) {
        const { value, ms } = await send('voyage', () =>
          options.reranker.rerank(query, missing, missing.length),
        );
        if (value.length === 0) throw new Error('A passage is too long for the rate limit');
        // With a higher rate limit, it would have been a single request.
        meter.pause(ms);
        replayed = Math.max(replayed, ms);
        for (const { index, score } of value) {
          const text = missing[index] ?? '';
          scores.set(text, score);
          await store.write(keyOf(text), { value: score, ms });
        }
        missing = missing.filter((text) => !scores.has(text));
      }
      meter.replay(replayed);
      return documents
        .map((text, index) => ({ index, score: scores.get(text) ?? 0 }))
        .sort((a, b) => b.score - a.score)
        .slice(0, topK);
    },
  };

  // The signals of the callers are not passed on, because they would also count the pauses.
  const llm: Llm = {
    generateText: (prompt) =>
      ask(['text', models.llm, prompt], () => options.llm.generateText(prompt)),
    async generateJson<T extends z.ZodType>(
      prompt: { system: string; user: string },
      schema: T,
      callOptions?: { fast?: boolean },
    ): Promise<z.infer<T>> {
      const { fast = false } = callOptions ?? {};
      const key = ['json', models.llm, prompt, z.toJSONSchema(schema), fast];
      return schema.parse(await ask(key, () => options.llm.generateJson(prompt, schema, { fast })));
    },
    async *streamText(prompt, { schema, timeoutMs } = {}) {
      const key = ['stream', models.llm, prompt, schema && z.toJSONSchema(schema)];
      yield await ask(key, async () => {
        let text = '';
        for await (const piece of options.llm.streamText(prompt, {
          ...(schema && { schema }),
          ...(timeoutMs !== undefined && { timeoutMs }),
        })) {
          text += piece;
        }
        return text;
      });
    },
    async extractPdfPages(pdf, pages) {
      const file = createHash('sha256').update(pdf).digest('hex');
      const entries = await ask(['pages', models.llm, file, pages], async () => [
        ...(await options.llm.extractPdfPages(pdf, pages)),
      ]);
      return new Map(entries);
    },
  };

  return { embedder, reranker, llm };
}
