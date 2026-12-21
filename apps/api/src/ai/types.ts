import type { z } from 'zod';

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
  embedQuery(text: string, options?: CallOptions): Promise<number[]>;
}

export interface Reranker {
  /** The most relevant documents first. Each index points into `documents`. */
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
    options?: CallOptions & { timeoutMs?: number },
  ): Promise<z.infer<T>>;
  streamText(prompt: Prompt, options?: CallOptions): AsyncIterable<string>;
  /** Reads pages by looking at them. Returns Markdown by page number, counted from 1. */
  extractPdfPages(
    pdf: Uint8Array,
    pageNumbers: number[],
    options?: CallOptions,
  ): Promise<Map<number, string>>;
}
