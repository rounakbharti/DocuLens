/**
 * Estimates how many tokens a text takes, erring on the high side for non-Latin scripts.
 * Good enough to size chunks and requests without shipping a tokenizer.
 */
export function estimateTokens(text: string): number {
  const nonLatin = text.match(/[\u0370-\uffff]/g)?.length ?? 0;
  return Math.ceil((text.length - nonLatin) / 4 + nonLatin);
}
