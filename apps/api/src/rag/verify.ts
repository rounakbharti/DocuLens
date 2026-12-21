// Checks that a quote really is in the passage it is said to come from. The model writes the
// quotes, so none of them is trusted until it has been found.

const MIN_QUOTE_LENGTH = 12;
const NUMBER = /^[^\p{L}\d]*\d[\d.,:/]*[^\p{L}\d]*$/u;

interface Normalised {
  text: string;
  /** Where each character of `text` comes from in the original. */
  positions: number[];
}

/** Evens out what may differ without changing the meaning: case, spacing, dashes and markup. */
function normalise(original: string): Normalised {
  let text = '';
  const positions: number[] = [];
  let index = 0;
  for (const char of original) {
    const replacement = char
      .replace(/[\ufb00-\ufb06]/, (ligature) => ligature.normalize('NFKC'))
      .replace(/[‘’‚‛′]/, "'")
      .replace(/[“”„‟″«»]/, '"')
      .replace(/[‐‑‒–—―−]/, '-')
      .replace(/[*`\u00ad\u200b]/, '')
      // Table cells are separated by pipes.
      .replace(/[\s|\\]/, ' ')
      .toLowerCase();
    if (replacement !== ' ' || (text !== '' && !text.endsWith(' '))) {
      text += replacement;
      for (let i = 0; i < replacement.length; i++) positions.push(index);
    }
    index += char.length;
  }
  return { text, positions };
}

const isWord = (char: string | undefined) => char !== undefined && /[\p{L}\d]/u.test(char);

/** Whether the match starts and ends between words, so that "250" is not found in "1,250". */
function isWhole(text: string, start: number, end: number): boolean {
  if (isWord(text[start]) && isWord(text[start - 1])) return false;
  if (isWord(text[end - 1]) && isWord(text[end])) return false;
  const cutsNumberBefore =
    /\d/.test(text[start] ?? '') && /\d[.,]$/.test(text.slice(Math.max(0, start - 2), start));
  const cutsNumberAfter =
    /\d/.test(text[end - 1] ?? '') && /^[.,]\d/.test(text.slice(end, end + 2));
  return !cutsNumberBefore && !cutsNumberAfter;
}

function findWhole(text: string, part: string, from: number): number {
  for (let at = text.indexOf(part, from); at !== -1; at = text.indexOf(part, at + 1)) {
    if (isWhole(text, at, at + part.length)) return at;
  }
  return -1;
}

export interface VerifiedQuote {
  /** The words as they are in the passage, not as the model wrote them. */
  text: string;
  /** Where the quote starts in the passage. */
  start: number;
}

/**
 * Finds a quote in a passage. A quote may leave parts out with an ellipsis, in which case every
 * part has to be there, in order. Returns undefined if it isn't, or is too short to prove anything.
 */
export function verifyQuote(quote: string, passage: string): VerifiedQuote | undefined {
  const parts = quote
    .normalize('NFC')
    .split(/\[?(?:…|\.{3,})\]?/)
    .map((part) => normalise(part).text.replace(/^["'\s]+|["'\s]+$/g, ''))
    .filter((part) => part !== '');
  if (parts.length === 0) return undefined;
  if (parts.some((part) => part.length < MIN_QUOTE_LENGTH && !NUMBER.test(part))) return undefined;

  const { text, positions } = normalise(passage);
  const found: string[] = [];
  let first: number | undefined;
  let from = 0;
  for (const part of parts) {
    const at = findWhole(text, part, from);
    if (at === -1) return undefined;
    from = at + part.length;
    const start = positions[at] ?? 0;
    first ??= start;
    // Up to where the next character comes from, without the space or markup in between.
    found.push(passage.slice(start, positions[from] ?? passage.length).replace(/[\s|*`\\]+$/, ''));
  }
  return { text: found.join(' … '), start: first ?? 0 };
}

/** Where each page starts within a passage. Pages are in order, and the first starts at 0. */
export type PageOffsets = { page: number; offset: number }[];

export function pageAt(offsets: PageOffsets, position: number): number | null {
  return offsets.findLast(({ offset }) => offset <= position)?.page ?? null;
}
