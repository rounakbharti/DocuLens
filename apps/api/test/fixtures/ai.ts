import type { Embedder, Llm, Prompt, Reranker } from '../../src/ai/types.js';
import { EMBEDDING_DIMENSIONS } from '../../src/db/schema.js';

const wordsOf = (text: string) => text.toLowerCase().match(/\p{L}+|\d+/gu) ?? [];

/** Counts words, so texts that share words get similar vectors. */
function embed(text: string): number[] {
  const vector = Array<number>(EMBEDDING_DIMENSIONS).fill(0);
  for (const word of wordsOf(text)) {
    let hash = 0;
    for (const char of word) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) % EMBEDDING_DIMENSIONS;
    vector[hash] = (vector[hash] ?? 0) + 1;
  }
  const length = Math.hypot(...vector) || 1;
  return vector.map((value) => value / length);
}

export const fakeEmbedder: Embedder = {
  dimensions: EMBEDDING_DIMENSIONS,
  async embedDocuments(texts, { onProgress } = {}) {
    await onProgress?.(texts.length);
    return texts.map(embed);
  },
  embedQuery: (text) => Promise.resolve(embed(text)),
};

/** Counts the longer words of the question that a text contains. */
function overlap(question: string, text: string): number {
  const words = new Set(wordsOf(text));
  return new Set(wordsOf(question).filter((word) => word.length > 3 && words.has(word))).size;
}

export const fakeReranker: Reranker = {
  rerank: (query, documents, topK) =>
    Promise.resolve(
      documents
        .map((text, index) => ({ index, score: overlap(query, text) }))
        .sort((a, b) => b.score - a.score)
        .slice(0, topK),
    ),
};

export const sourcesIn = ({ user }: Prompt): { id: string; text: string }[] =>
  [...user.matchAll(/<source id="(S\d+)"[^>]*>\n([^]*?)\n<\/source>/g)].map(
    ([, id = '', text = '']) => ({ id, text }),
  );

/**
 * Answers with the sentence that shares the most words with the question, if there is one. A
 * question that asks for "everything" gets that sentence many times over, to be a long answer.
 */
export function quoteBestSentence(prompt: Prompt): unknown {
  const question = /<question>\n([^]*)\n<\/question>/.exec(prompt.user)?.[1] ?? '';
  const [best] = sourcesIn(prompt)
    .flatMap(({ id, text }) =>
      text.split(/(?<=[.!?])\s+/).map((quote) => ({ id, quote, score: overlap(question, quote) })),
    )
    .sort((a, b) => b.score - a.score);
  if (!best?.score) return { answerable: false, sentences: [] };
  const sentence = { text: best.quote, citations: [{ source: best.id, quote: best.quote }] };
  const times = question.includes('everything') ? 100 : 1;
  return { answerable: true, sentences: Array<typeof sentence>(times).fill(sentence) };
}

export const fakeSummary = {
  summary: 'An agreement about renting a home.',
  keyTopics: ['Rent', 'Deposit'],
  suggestedQuestions: ['When is the rent due?'],
};

const unexpected = () => Promise.reject(new Error('Not expected in this test'));

export interface FakeLlmOptions {
  /** The reply to every request for JSON, checked against the schema that was asked for. */
  json?: unknown;
  /** The answer that is streamed, in small pieces. */
  answer?: (prompt: Prompt) => unknown;
  /** The Markdown for a page that is read visually. */
  readPage?: (page: number) => string;
  /** Time between the pieces. */
  delayMs?: number;
}

export const fakeLlm = ({
  json = fakeSummary,
  answer = quoteBestSentence,
  readPage,
  delayMs = 0,
}: FakeLlmOptions = {}): Llm => ({
  generateText: unexpected,
  generateJson: async (_prompt, schema) => schema.parse(json),
  async *streamText(prompt, { signal } = {}) {
    for (const piece of JSON.stringify(answer(prompt)).match(/[^]{1,20}/g) ?? []) {
      if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs));
      signal?.throwIfAborted();
      yield piece;
    }
  },
  extractPdfPages: (_pdf, pages) =>
    readPage ? Promise.resolve(new Map(pages.map((page) => [page, readPage(page)]))) : unexpected(),
});

/** The gate lets questions through that share at least one longer word with a passage. */
export const fakeAi = {
  embedder: fakeEmbedder,
  reranker: fakeReranker,
  llm: fakeLlm(),
  gateThreshold: 0.5,
};
