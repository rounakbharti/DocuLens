import pLimit from 'p-limit';
import type { Llm } from '../../ai/types.js';
import { isTemporary, QuotaExhausted } from '../../ai/retry.js';
import type { Logger } from '../../lib/logger.js';
import { cleanText } from './clean-text.js';
import type { ExtractedPage } from './index.js';
import { repairTranscription } from './repair-transcription.js';

export const PAGES_PER_REQUEST = 5;
/** Leaves room for questions, which use the same model and matter more. */
const CONCURRENT_REQUESTS = 2;
const MIN_NUMBERS_KEPT = 0.9;
const MIN_WORDS_KEPT = 0.8;

export interface VisualReading {
  pages: ExtractedPage[];
  /** What the user should know about how the pages were read. */
  notes: string[];
  requests: number;
  /** Whether pages were left out because the model was overloaded, so that trying later may help. */
  incomplete: boolean;
}

export interface VisualReadingOptions {
  maxPages: number;
  signal: AbortSignal;
  onProgress?: (done: number, total: number) => Promise<void>;
}

function countTokens(text: string, pattern: RegExp): Map<string, number> {
  const counts = new Map<string, number>();
  for (const [token] of text.toLowerCase().matchAll(pattern)) {
    counts.set(token, (counts.get(token) ?? 0) + 1);
  }
  return counts;
}

/** The share of matches in `expected` that are also in `actual`, counting repeated ones. */
function share(expected: string, actual: string, pattern: RegExp): number {
  const wanted = countTokens(expected, pattern);
  const found = countTokens(actual, pattern);
  let total = 0;
  let kept = 0;
  for (const [token, count] of wanted) {
    total += count;
    kept += Math.min(count, found.get(token) ?? 0);
  }
  return total === 0 ? 1 : kept / total;
}

/** Whether a transcription has the numbers and words that the PDF itself says are on the page. */
export function isFaithful(transcription: string, embeddedText: string): boolean {
  return (
    share(embeddedText, transcription, /\d+(?:[.,]\d+)*/g) >= MIN_NUMBERS_KEPT &&
    share(embeddedText, transcription, /\p{L}{4,}/gu) >= MIN_WORDS_KEPT
  );
}

/** Such as "2–4, 7". */
export function pageRanges(numbers: number[]): string {
  const ranges: [number, number][] = [];
  for (const number of [...numbers].sort((a, b) => a - b)) {
    const last = ranges.at(-1);
    if (last && number === last[1] + 1) last[1] = number;
    else ranges.push([number, number]);
  }
  return ranges.map(([from, to]) => (from === to ? `${from}` : `${from}–${to}`)).join(', ');
}

const pagesLabel = (numbers: number[]) =>
  `${numbers.length === 1 ? 'Page' : 'Pages'} ${pageRanges(numbers)}`;

const withoutFence = (markdown: string) =>
  /^\s*```(?:markdown|md)?\n([^]*?)\n?```\s*$/.exec(markdown)?.[1] ?? markdown;

/**
 * Has a model look at the pages that plain text extraction doesn't do justice to: scans and
 * complicated tables. Where that fails, or the result doesn't match the text in the PDF, the text
 * stays as it was.
 */
export async function readVisually(
  { llm, logger }: { llm: Llm; logger: Logger },
  pdf: Uint8Array,
  pages: ExtractedPage[],
  { maxPages, signal, onProgress }: VisualReadingOptions,
): Promise<VisualReading> {
  const complex = pages.filter((page) => page.complex && page.page !== null);
  // Without a closer look there is nothing at all from a scan, so scans come first.
  const chosen = [
    ...complex.filter((page) => page.text === ''),
    ...complex.filter((page) => page.text !== ''),
  ]
    .slice(0, maxPages)
    .flatMap(({ page }) => page ?? [])
    .sort((a, b) => a - b);

  const transcriptions = new Map<number, string>();
  let requests = 0;
  let done = 0;
  let outage: unknown;

  async function read(numbers: number[]): Promise<void> {
    requests++;
    try {
      const result = await llm.extractPdfPages(pdf, numbers, { signal });
      for (const [page, markdown] of result) {
        transcriptions.set(page, cleanText(withoutFence(markdown)));
      }
    } catch (err) {
      signal.throwIfAborted();
      // Better to finish the document later than to leave out what these pages say.
      if (err instanceof QuotaExhausted) throw err;
      if (isTemporary(err)) outage = err;
      else if (numbers.length > 1) {
        // One page may be what the model can't handle, or all of them may be too large together.
        const half = Math.ceil(numbers.length / 2);
        await read(numbers.slice(0, half));
        await read(numbers.slice(half));
        return;
      }
      logger.warn({ err, pages: numbers.length }, 'could not read pages visually');
    }
    done += numbers.length;
    await onProgress?.(done, chosen.length);
  }

  const limit = pLimit(CONCURRENT_REQUESTS);
  const batches: number[][] = [];
  for (let i = 0; i < chosen.length; i += PAGES_PER_REQUEST) {
    batches.push(chosen.slice(i, i + PAGES_PER_REQUEST));
  }
  await Promise.all(batches.map((batch) => limit(() => read(batch))));

  const seen: number[] = [];
  const unreadable: number[] = [];
  const doubtful: number[] = [];
  const result = pages.map((page): ExtractedPage => {
    if (!page.complex || page.page === null) return page;
    const text = transcriptions.get(page.page) ?? '';
    if (text !== '' && isFaithful(text, page.text)) {
      if (page.text === '') seen.push(page.page);
      return { ...page, text: repairTranscription(text, page.rows, page.text) };
    }
    (page.text === '' ? unreadable : doubtful).push(page.page);
    return page;
  });
  if (doubtful.length > 0) {
    logger.warn({ pages: doubtful.length }, 'kept the text in the PDF for complicated pages');
  }
  // The model being overloaded says nothing about the document, so that is worth another try.
  if (outage && result.every(({ text }) => text === '')) throw outage;

  const notes = [
    seen.length > 0 &&
      `${pagesLabel(seen)}: read from an image. Check important details in the original.`,
    doubtful.length > 0 &&
      `${pagesLabel(doubtful)}: complicated tables here may not have been read correctly.`,
    unreadable.length > 0 && `${pagesLabel(unreadable)}: could not be read.`,
    complex.length > maxPages &&
      `This document has ${complex.length} scanned or complicated pages. Only ${maxPages} were looked at closely.`,
  ].filter((note) => note !== false);
  return { pages: result, notes, requests, incomplete: outage !== undefined };
}
