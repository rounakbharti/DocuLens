import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { createGemini } from '../../src/ai/gemini.js';
import { RateLimiter } from '../../src/ai/rate-limiter.js';
import type { AiCall, OnAiCall } from '../../src/ai/types.js';
import { batchTexts, createVoyage } from '../../src/ai/voyage.js';
import { EMBEDDING_DIMENSIONS } from '../../src/db/schema.js';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

type Handler = (url: string, body: Record<string, unknown>) => Response;

function fakeFetch(handler: Handler) {
  const urls: string[] = [];
  const send = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const body = input instanceof Request ? await input.text() : String(init?.body as string);
    urls.push(url);
    return handler(url, JSON.parse(body) as Record<string, unknown>);
  }) as typeof fetch;
  return { send, urls };
}

// Waiting only moves the clock.
vi.mock('node:timers/promises', () => ({
  setTimeout: (ms: number) => Promise.resolve(void vi.setSystemTime(Date.now() + ms)),
}));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('RateLimiter', () => {
  it('waits until there is room for another request, and for its tokens', async () => {
    const limiter = new RateLimiter({ requestsPerMinute: 3, tokensPerMinute: 100 });
    const start = Date.now();
    await limiter.acquire(60);
    await limiter.acquire(30);
    expect(Date.now() - start).toBeLessThan(60_000);
    await limiter.acquire(1);
    expect(Date.now() - start).toBeGreaterThanOrEqual(60_000);
    await limiter.acquire(100);
    expect(Date.now() - start).toBeGreaterThanOrEqual(120_000);
  });

  it('counts the real size once it is known', async () => {
    const limiter = new RateLimiter({ requestsPerMinute: 10, tokensPerMinute: 100 });
    const start = Date.now();
    (await limiter.acquire(100)).tokens = 10;
    await limiter.acquire(90);
    expect(Date.now() - start).toBeLessThan(60_000);
  });

  it('keeps a request free for someone who is waiting', async () => {
    const limiter = new RateLimiter({ requestsPerMinute: 3, tokensPerMinute: 100 });
    const start = Date.now();
    await limiter.acquire(1);
    await limiter.acquire(1);
    await limiter.acquire(1, { urgent: true });
    expect(Date.now() - start).toBeLessThan(60_000);
    await expect(limiter.acquire(1, { urgent: true, maxWaitMs: 1_000 })).rejects.toThrow(
      'No room within the rate limit',
    );
    await limiter.acquire(1);
    expect(Date.now() - start).toBeGreaterThanOrEqual(60_000);
  });

  it('lets others through when one gives up', async () => {
    const limiter = new RateLimiter({ requestsPerMinute: 1, tokensPerMinute: 100 });
    await limiter.acquire(1);
    const impatient = limiter.acquire(1, { signal: AbortSignal.abort() });
    const patient = limiter.acquire(1);
    await expect(impatient).rejects.toThrow();
    await expect(patient).resolves.toBeDefined();
  });
});

describe('Voyage', () => {
  const vector = (first: number) =>
    Array.from({ length: EMBEDDING_DIMENSIONS }, (_, i) => (i === 0 ? first : 0));
  const voyage = (send: typeof fetch) =>
    createVoyage({
      apiKey: 'key',
      rerankModel: 'rerank-3',
      rateLimit: { requestsPerMinute: 100, tokensPerMinute: 3_000 },
      fetch: send,
    });

  it('batches by size and keeps the order', () => {
    expect(batchTexts(['a'.repeat(40), 'b'.repeat(40), 'c'.repeat(400), 'd'], 20)).toEqual([
      ['a'.repeat(40), 'b'.repeat(40)],
      ['c'.repeat(400)],
      ['d'],
    ]);
    expect(batchTexts([], 20)).toEqual([]);
  });

  it('embeds in batches, returns vectors in order and reports progress', async () => {
    const { send, urls } = fakeFetch((_, body) => {
      const input = body.input as string[];
      const data = input.map((text, index) => ({ index, embedding: vector(text.length) }));
      return json({ data: data.reverse(), usage: { total_tokens: 1 } });
    });
    const progress: number[] = [];
    const vectors = await voyage(send).embedDocuments(['a', 'bb', 'c'.repeat(6_000)], {
      onProgress: (done) => Promise.resolve(void progress.push(done)),
    });
    expect(vectors.map(([first]) => first)).toEqual([1, 2, 6_000]);
    expect(progress).toEqual([2, 3]);
    expect(urls).toHaveLength(2);
  });

  it('tries again when rate limited, but not when the key is wrong', async () => {
    const statuses = [429, 200];
    const { send, urls } = fakeFetch(() =>
      json(
        { data: [{ index: 0, embedding: vector(1) }], usage: { total_tokens: 1 } },
        statuses.shift(),
      ),
    );
    await expect(voyage(send).embedQuery('hello')).resolves.toHaveLength(EMBEDDING_DIMENSIONS);
    expect(urls).toHaveLength(2);

    const refused = fakeFetch(() => json({ detail: 'secret text' }, 401));
    await expect(voyage(refused.send).embedQuery('hello')).rejects.toThrow(
      'Voyage responded with status 401',
    );
    expect(refused.urls).toHaveLength(1);
  });

  it('returns the best matches first', async () => {
    const { send } = fakeFetch(() =>
      json({
        data: [
          { index: 0, relevance_score: 0.2 },
          { index: 2, relevance_score: 0.9 },
        ],
        usage: { total_tokens: 1 },
      }),
    );
    expect(await voyage(send).rerank('q', ['a', 'b', 'c'], 2)).toEqual([
      { index: 2, score: 0.9 },
      { index: 0, score: 0.2 },
    ]);
  });
});

describe('reranking within the rate limit', () => {
  it('leaves out what does not fit, and fails instead of waiting for the next minute', async () => {
    const sent: unknown[] = [];
    const { send } = fakeFetch((_, body) => {
      sent.push(body.documents);
      return json({ data: [], usage: { total_tokens: 800 } });
    });
    const reranker = createVoyage({
      apiKey: 'key',
      rerankModel: 'rerank-3',
      rateLimit: { requestsPerMinute: 3, tokensPerMinute: 1_000 },
      fetch: send,
    });
    const documents = ['a', 'b', 'c'].map((letter) => letter.repeat(1_600));
    await reranker.rerank('q', documents, 3);
    expect(sent).toEqual([documents.slice(0, 2)]);
    await expect(reranker.rerank('q', documents, 3)).rejects.toThrow('No room');
    expect(sent).toHaveLength(1);
  });
});

describe('Gemini', () => {
  const reply = (text: string) =>
    json({ candidates: [{ content: { role: 'model', parts: [{ text }] } }] });
  const gemini = (handler: Handler, onCall?: OnAiCall) => {
    const { send, urls } = fakeFetch(handler);
    const llm = createGemini({
      apiKey: 'key',
      model: 'main',
      fallbackModel: 'spare',
      requestsPerMinute: 1000,
      ...(onCall && { onCall }),
      fetch: send,
    });
    return { llm, models: () => urls.map((url) => /models\/(\w+)/.exec(url)?.[1]) };
  };
  const prompt = { system: 'Be brief.', user: 'Hello' };

  it('falls back to the second model when the first stays overloaded', async () => {
    const { llm, models } = gemini((url) =>
      url.includes('main') ? json({ error: { message: 'busy' } }, 503) : reply('Hi'),
    );
    expect(await llm.generateText(prompt)).toBe('Hi');
    expect(models()).toEqual(['main', 'main', 'main', 'spare']);
    // It is left alone for a while, then gets another chance.
    await llm.generateText(prompt);
    expect(models().slice(4)).toEqual(['spare']);
    vi.setSystemTime(Date.now() + 3 * 60_000);
    await llm.generateText(prompt);
    expect(models().slice(5, 6)).toEqual(['main']);
  });

  it('moves on to the second model when the first does not answer in time', async () => {
    const models: string[] = [];
    const llm = createGemini({
      apiKey: 'key',
      model: 'main',
      fallbackModel: 'spare',
      requestsPerMinute: 1000,
      fetch: (input, init) => {
        const url = input instanceof Request ? input.url : String(input);
        const signal = input instanceof Request ? input.signal : init?.signal;
        models.push(url.includes('main') ? 'main' : 'spare');
        if (!url.includes('main')) return Promise.resolve(reply('{"answer": 1}'));
        return new Promise((_, reject) => {
          signal?.addEventListener('abort', () => reject(signal.reason as Error));
        });
      },
    });
    const schema = z.object({ answer: z.number() });
    expect(await llm.generateJson(prompt, schema, { timeoutMs: 50 })).toEqual({ answer: 1 });
    expect(models).toEqual(['main', 'spare']);
  });

  const dailyLimit = () =>
    json(
      {
        error: {
          status: 'RESOURCE_EXHAUSTED',
          details: [
            { violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }] },
          ],
        },
      },
      429,
    );

  it('leaves a model alone until the next day once its daily quota is used up', async () => {
    vi.setSystemTime('2026-12-22T02:00:00Z');
    const calls: AiCall[] = [];
    const { llm, models } = gemini(
      (url) => (url.includes('main') ? dailyLimit() : reply('Hi')),
      (call) => calls.push(call),
    );
    expect(await llm.generateText(prompt)).toBe('Hi');
    vi.setSystemTime('2026-12-22T07:59:00Z');
    await llm.generateText(prompt);
    expect(models()).toEqual(['main', 'spare', 'spare']);
    vi.setSystemTime('2026-12-22T08:00:00Z');
    await llm.generateText(prompt);
    expect(models().slice(3)).toEqual(['main', 'spare']);
    expect(calls.map(({ service, error }) => [service, error])).toEqual([
      ['main', 'quota'],
      ['spare', undefined],
      ['spare', undefined],
      ['main', 'quota'],
      ['spare', undefined],
    ]);
  });

  it('says when there is a new quota once it is used up for both models', async () => {
    vi.setSystemTime('2026-12-22T02:00:00Z');
    const { llm, models } = gemini(dailyLimit);
    const usedUp = { name: 'QuotaExhausted', resetsAt: new Date('2026-12-22T08:00:00Z') };
    await expect(llm.generateText(prompt)).rejects.toMatchObject(usedUp);
    await expect(llm.streamText(prompt)[Symbol.asyncIterator]().next()).rejects.toMatchObject(
      usedUp,
    );
    expect(models()).toEqual(['main', 'spare']);
  });

  it('does not blame the quota while the other model is only overloaded', async () => {
    let mainIsBusy = true;
    const { llm } = gemini((url) => {
      if (url.includes('spare')) return json({ error: { message: 'busy' } }, 503);
      return mainIsBusy ? reply('Hi') : dailyLimit();
    });
    // The small model goes first here, and turns out to be overloaded.
    await llm.generateJson(prompt, z.unknown(), { fast: true }).catch(() => {});
    mainIsBusy = false;
    await expect(llm.generateText(prompt)).rejects.toThrow('Gemini responded with status 503');
  });

  it('reports the size of requests, also when a stream is left early', async () => {
    const calls: AiCall[] = [];
    const usageMetadata = { promptTokenCount: 12, candidatesTokenCount: 3, thoughtsTokenCount: 4 };
    const chunk = { candidates: [{ content: { role: 'model', parts: [{ text: 'a' }] } }] };
    const { llm } = gemini(
      () =>
        new Response(`data: ${JSON.stringify({ ...chunk, usageMetadata })}\n\n`.repeat(3), {
          headers: { 'Content-Type': 'text/event-stream' },
        }),
      (call) => calls.push(call),
    );
    for await (const text of llm.streamText(prompt)) {
      expect(text).toBe('a');
      break;
    }
    expect(calls).toMatchObject([{ service: 'main', inputTokens: 12, outputTokens: 7 }]);
    expect(calls[0]).not.toHaveProperty('error');
  });

  it('does not repeat a request that was refused', async () => {
    const { llm, models } = gemini(() => json({ error: { message: 'bad' } }, 400));
    await expect(llm.generateText(prompt)).rejects.toThrow('Gemini responded with status 400');
    expect(models()).toEqual(['main']);
  });

  it('checks JSON against the schema', async () => {
    const schema = z.object({ answer: z.number() });
    const good = gemini(() => reply('{"answer": 42}'));
    expect(await good.llm.generateJson(prompt, schema)).toEqual({ answer: 42 });
    const wrong = gemini(() => reply('{"answer": "42"}'));
    await expect(wrong.llm.generateJson(prompt, schema)).rejects.toThrow();
    const broken = gemini(() => reply('private words'));
    await expect(broken.llm.generateJson(prompt, schema)).rejects.toThrow(
      'Gemini returned invalid JSON',
    );
  });

  it('streams from the second model when the first stays silent', async () => {
    const models: string[] = [];
    const llm = createGemini({
      apiKey: 'key',
      model: 'main',
      fallbackModel: 'spare',
      requestsPerMinute: 1000,
      fetch: (input, init) => {
        const url = input instanceof Request ? input.url : String(input);
        const signal = input instanceof Request ? input.signal : init?.signal;
        models.push(url.includes('main') ? 'main' : 'spare');
        if (!url.includes('main')) {
          const event = { candidates: [{ content: { parts: [{ text: 'Hi' }] } }] };
          return Promise.resolve(
            new Response(`data: ${JSON.stringify(event)}\r\n\r\n`, {
              headers: { 'Content-Type': 'text/event-stream' },
            }),
          );
        }
        return new Promise((_, reject) => {
          signal?.addEventListener('abort', () => reject(signal.reason as Error));
        });
      },
    });
    const parts: string[] = [];
    for await (const part of llm.streamText(prompt, { timeoutMs: 50 })) parts.push(part);
    expect(parts).toEqual(['Hi']);
    expect(models).toEqual(['main', 'spare']);
  });

  describe('while all models are overloaded', () => {
    const overloaded = () => json({ error: { message: 'busy' } }, 503);
    const stream = () =>
      new Response(
        `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Hi' }] } }] })}\r\n\r\n`,
        { headers: { 'Content-Type': 'text/event-stream' } },
      );
    const read = async (pieces: AsyncIterable<string>) => {
      const parts: string[] = [];
      for await (const part of pieces) parts.push(part);
      return parts;
    };

    it('goes on trying as long as it is asked to, and says so', async () => {
      const calls: AiCall[] = [];
      let requests = 0;
      const { llm, models } = gemini(
        () => (++requests <= 6 ? overloaded() : stream()),
        (call) => calls.push(call),
      );
      const onBusy = vi.fn();
      expect(await read(llm.streamText(prompt, { patienceMs: 30_000, onBusy }))).toEqual(['Hi']);
      expect(onBusy).toHaveBeenCalledTimes(1);
      // The smaller model goes first in the second round.
      expect(models()).toEqual(['main', 'main', 'main', 'spare', 'spare', 'spare', 'spare']);
      expect(calls[0]).toMatchObject({ error: 'failed', reason: 'status 503' });
    });

    it('gives up after that', async () => {
      const { llm, models } = gemini(overloaded);
      const onBusy = vi.fn();
      await expect(read(llm.streamText(prompt, { patienceMs: 30_000, onBusy }))).rejects.toThrow(
        '503',
      );
      // After waits of 2, 4 and 8 seconds, another 16 would be too long.
      expect(onBusy).toHaveBeenCalledTimes(3);
      expect(models()).toHaveLength(6 + 3 * 2);
    });

    it('does not wait for someone who left', async () => {
      const { llm, models } = gemini(overloaded);
      const controller = new AbortController();
      const reading = read(
        llm.streamText(prompt, {
          patienceMs: 30_000,
          signal: controller.signal,
          onBusy: () => controller.abort(),
        }),
      );
      await expect(reading).rejects.toMatchObject({ name: 'AbortError' });
      expect(models()).toHaveLength(6);
    });

    it('does not repeat a request that was refused', async () => {
      const { llm, models } = gemini(() => json({ error: { message: 'bad' } }, 400));
      await expect(read(llm.streamText(prompt, { patienceMs: 30_000 }))).rejects.toThrow('400');
      expect(models()).toEqual(['main']);
    });
  });

  it('streams text', async () => {
    const event = (text: string) =>
      `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] })}\r\n\r\n`;
    const { llm } = gemini(
      () =>
        new Response(event('Hel') + event('lo'), {
          headers: { 'Content-Type': 'text/event-stream' },
        }),
    );
    const parts: string[] = [];
    for await (const part of llm.streamText(prompt)) parts.push(part);
    expect(parts).toEqual(['Hel', 'lo']);
  });
});
