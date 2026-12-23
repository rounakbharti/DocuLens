import type { z } from 'zod';

/** One request to an AI service. Says how much was sent, never what. */
export interface AiCall {
  /** The name of the service or the model. */
  service: string;
  ms: number;
  inputTokens?: number | undefined;
  outputTokens?: number | undefined;
  /** Missing if it worked. A request that is over the daily quota is refused and doesn't count. */
  error?: 'failed' | 'quota';
  /** Why it failed, such as "status 503". */
  reason?: string;
}

export type OnAiCall = (call: AiCall) => void;

export interface CallOptions {
  signal?: AbortSignal | undefined;
}

export interface Embedder {
  readonly dimensions: number;
  /** Returns one vector per text, in order. Reports how many are done after each batch. */
  embedDocuments(
    texts: string[],
    options?: CallOptions & { onProgress?: (done: number) => Promise<void> },
  ): Promise<number[][]>;
  /** Goes ahead of documents, and fails instead of waiting long, because someone is waiting. */
  embedQuery(text: string, options?: CallOptions): Promise<number[]>;
}

export interface Reranker {
  /**
   * The most relevant documents first. Each index points into `documents`. The last ones are left
   * out if there are more than the rate limit allows. Fails if it would have to wait.
   */
  rerank(
    query: string,
    documents: string[],
    topK: number,
    options?: CallOptions,
  ): Promise<{ index: number; score: number }[]>;
}

export interface Prompt {
  system: string;
  user: string;
}

export interface Llm {
  generateText(prompt: Prompt, options?: CallOptions): Promise<string>;
  generateJson<T extends z.ZodType>(
    prompt: Prompt,
    schema: T,
    /** `timeoutMs` is how long each model gets to answer before the next one is tried. */
    options?: CallOptions & {
      timeoutMs?: number;
      /** Starts with the smaller model, for simple tasks that someone is waiting for. */
      fast?: boolean;
    },
  ): Promise<z.infer<T>>;
  /** With a schema, the text is JSON that should follow it. */
  streamText(
    prompt: Prompt,
    options?: CallOptions & {
      schema?: z.ZodType;
      /** How long a model may be silent, before it starts and in between. */
      timeoutMs?: number;
      /** How long to go on trying while every model is overloaded. */
      patienceMs?: number;
      /** Called before each new attempt because of that. */
      onBusy?: () => void;
    },
  ): AsyncIterable<string>;
  /** Reads pages by looking at them. Returns Markdown by page number, counted from 1. */
  extractPdfPages(
    pdf: Uint8Array,
    pageNumbers: number[],
    options?: CallOptions,
  ): Promise<Map<number, string>>;
}
