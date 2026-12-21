import type { Embedder, Llm } from '../../src/ai/types.js';
import { EMBEDDING_DIMENSIONS } from '../../src/db/schema.js';

/** Counts words, so texts that share words get similar vectors. */
function embed(text: string): number[] {
  const vector = Array<number>(EMBEDDING_DIMENSIONS).fill(0);
  for (const word of text.toLowerCase().match(/\p{L}+|\d+/gu) ?? ['']) {
    let hash = 0;
    for (const char of word) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) % EMBEDDING_DIMENSIONS;
    vector[hash] = (vector[hash] ?? 0) + 1;
  }
  const length = Math.hypot(...vector);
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

const unexpected = () => Promise.reject(new Error('Not expected in this test'));

/** Answers every request for JSON with `json`, checked against the schema that was asked for. */
export const fakeLlm = (json: unknown): Llm => ({
  generateText: unexpected,
  generateJson: async (_prompt, schema) => schema.parse(json),
  // eslint-disable-next-line require-yield
  async *streamText() {
    await unexpected();
  },
  extractPdfPages: unexpected,
});

export const fakeSummary = {
  summary: 'An agreement about renting a home.',
  keyTopics: ['Rent', 'Deposit'],
  suggestedQuestions: ['When is the rent due?'],
};
