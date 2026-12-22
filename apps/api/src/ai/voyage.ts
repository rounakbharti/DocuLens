import { z } from 'zod';
import { EMBEDDING_DIMENSIONS } from '../db/schema.js';
import { RateLimiter, type AcquireOptions, type RateLimit } from './rate-limiter.js';
import { AiServiceError, retry } from './retry.js';
import { estimateTokens } from './tokens.js';
import type { AiCall, CallOptions, Embedder, OnAiCall, Reranker } from './types.js';

const API_URL = 'https://api.voyageai.com/v1';
const EMBEDDING_MODEL = 'voyage-4';
const TIMEOUT_MS = 60_000;
const URGENT_TIMEOUT_MS = 10_000;
const URGENT_MAX_WAIT_MS = 20_000;
const MAX_BATCH_TEXTS = 128;
const MAX_BATCH_TOKENS = 40_000;
const MAX_RERANK_TOKENS = 200_000;

const Embeddings = z.object({
  data: z.array(
    z.object({ index: z.number(), embedding: z.array(z.number()).length(EMBEDDING_DIMENSIONS) }),
  ),
  usage: z.object({ total_tokens: z.number() }),
});

const Ranking = z.object({
  data: z.array(z.object({ index: z.number(), relevance_score: z.number() })),
  usage: z.object({ total_tokens: z.number() }),
});

export interface VoyageOptions {
  apiKey: string;
  rerankModel: string;
  /** Applies to each model separately. */
  rateLimit: RateLimit;
  onCall?: OnAiCall;
  fetch?: typeof fetch;
}

/** Groups texts into requests that stay within `maxTokens`, keeping their order. */
export function batchTexts(texts: string[], maxTokens: number): string[][] {
  const batches: string[][] = [];
  let batch: string[] = [];
  let tokens = 0;
  for (const text of texts) {
    const size = estimateTokens(text);
    if (batch.length > 0 && (tokens + size > maxTokens || batch.length === MAX_BATCH_TEXTS)) {
      batches.push(batch);
      batch = [];
      tokens = 0;
    }
    batch.push(text);
    tokens += size;
  }
  if (batch.length > 0) batches.push(batch);
  return batches;
}

export function createVoyage({
  apiKey,
  rerankModel,
  rateLimit,
  onCall,
  fetch: send = fetch,
}: VoyageOptions): Embedder & Reranker {
  const embedLimiter = new RateLimiter(rateLimit);
  const rerankLimiter = new RateLimiter(rateLimit);
  // Two batches a minute, with some tokens to spare for questions.
  const batchTokens = Math.min(MAX_BATCH_TOKENS, Math.floor(rateLimit.tokensPerMinute * 0.45));
  // Sizes are estimates, so stay below the limit.
  const rerankTokens = Math.min(MAX_RERANK_TOKENS, Math.floor(rateLimit.tokensPerMinute * 0.85));

  async function post<T extends z.ZodType<{ usage: { total_tokens: number } }>>(
    path: string,
    body: object,
    schema: T,
    limiter: RateLimiter,
    tokens: number,
    options: AcquireOptions,
  ): Promise<z.infer<T>> {
    const { signal, urgent } = options;
    return retry(
      async () => {
        const use = await limiter.acquire(tokens, options);
        const timeout = AbortSignal.timeout(urgent ? URGENT_TIMEOUT_MS : TIMEOUT_MS);
        const startedAt = Date.now();
        const report = (outcome: Pick<AiCall, 'inputTokens' | 'error'>) =>
          onCall?.({ service: 'voyage', ms: Date.now() - startedAt, ...outcome });
        try {
          const res = await send(`${API_URL}${path}`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
            signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
          });
          if (!res.ok) {
            await res.body?.cancel();
            throw new AiServiceError('Voyage', res.status);
          }
          const result = schema.parse(await res.json());
          use.tokens = result.usage.total_tokens;
          report({ inputTokens: use.tokens });
          return result;
        } catch (err) {
          report({ error: 'failed' });
          throw err;
        }
      },
      urgent
        ? { attempts: 2, delayMs: 500, maxDelayMs: 500, signal }
        : { attempts: 6, delayMs: 2_000, maxDelayMs: 60_000, signal },
    );
  }

  async function embed(input: string[], inputType: 'document' | 'query', options: AcquireOptions) {
    const { data } = await post(
      '/embeddings',
      {
        model: EMBEDDING_MODEL,
        input,
        input_type: inputType,
        output_dimension: EMBEDDING_DIMENSIONS,
      },
      Embeddings,
      embedLimiter,
      input.reduce((sum, text) => sum + estimateTokens(text), 0),
      options,
    );
    if (data.length !== input.length)
      throw new Error('Voyage returned the wrong number of vectors');
    return data.sort((a, b) => a.index - b.index).map(({ embedding }) => embedding);
  }

  return {
    dimensions: EMBEDDING_DIMENSIONS,

    async embedDocuments(texts, { signal, onProgress } = {}) {
      const vectors: number[][] = [];
      for (const batch of batchTexts(texts, batchTokens)) {
        vectors.push(...(await embed(batch, 'document', { signal })));
        await onProgress?.(vectors.length);
      }
      return vectors;
    },

    async embedQuery(text, { signal }: CallOptions = {}) {
      const [vector] = await embed([text], 'query', {
        signal,
        urgent: true,
        maxWaitMs: URGENT_MAX_WAIT_MS,
      });
      if (!vector) throw new Error('Voyage returned no vector');
      return vector;
    },

    async rerank(query, documents, topK, { signal }: CallOptions = {}) {
      // The query is read again for every document.
      const queryTokens = estimateTokens(query);
      const fitting: string[] = [];
      let tokens = 0;
      for (const text of documents) {
        const size = estimateTokens(text) + queryTokens;
        if (tokens + size > rerankTokens) break;
        fitting.push(text);
        tokens += size;
      }
      if (fitting.length === 0) return [];
      const { data } = await post(
        '/rerank',
        {
          model: rerankModel,
          query,
          documents: fitting,
          top_k: Math.min(topK, fitting.length),
        },
        Ranking,
        rerankLimiter,
        tokens,
        { signal, urgent: true, maxWaitMs: 0 },
      );
      return data
        .map(({ index, relevance_score: score }) => ({ index, score }))
        .sort((a, b) => b.score - a.score);
    },
  };
}
