import { describe, expect, it } from 'vitest';
import { AiServiceError } from '../../src/ai/retry.js';
import { joinContinuedTables } from '../../src/ingestion/extract/continued-tables.js';
import type { ExtractedPage } from '../../src/ingestion/extract/index.js';
import { isFaithful, pageRanges, readVisually } from '../../src/ingestion/extract/read-visually.js';
import { createLogger } from '../../src/lib/logger.js';
import { fakeLlm } from '../fixtures/ai.js';

const logger = createLogger('silent');
const { signal } = new AbortController();
const pdf = new Uint8Array();
const page = (number: number, text = '', complex = true): ExtractedPage => ({
  page: number,
  text,
  complex,
});

/** Reads pages with a model that handles each request as told, and records the requests. */
async function read(
  pages: ExtractedPage[],
  answer: (numbers: number[]) => Map<number, string>,
  maxPages = 60,
) {
  const requests: number[][] = [];
  const llm = {
    ...fakeLlm(),
    extractPdfPages: (_pdf: Uint8Array, numbers: number[]) => {
      requests.push(numbers);
      return new Promise<Map<number, string>>((resolve) => resolve(answer(numbers)));
    },
  };
  const result = await readVisually({ llm, logger }, pdf, pages, { maxPages, signal });
  return { ...result, sent: requests };
}
const readAll = (numbers: number[]) => new Map(numbers.map((n) => [n, `Text of page ${n}`]));

describe('readVisually', () => {
  it('sends only complex pages, a few at a time', async () => {
    const pages = Array.from({ length: 14 }, (_, i) => page(i + 1, '', i % 2 === 0));
    const { sent, pages: result, notes, requests } = await read(pages, readAll);
    expect(sent).toEqual([
      [1, 3, 5, 7, 9],
      [11, 13],
    ]);
    expect(requests).toBe(2);
    expect(result[2]?.text).toBe('Text of page 3');
    expect(result[3]?.text).toBe('');
    expect(notes).toEqual([
      'Pages 1, 3, 5, 7, 9, 11, 13: read from an image. Check important details in the original.',
    ]);
  });

  it('makes no request when there is nothing to look at', async () => {
    const { sent, notes } = await read([page(1, 'Plain text', false)], readAll);
    expect({ sent, notes }).toEqual({ sent: [], notes: [] });
  });

  it('keeps the text of the PDF when the transcription does not match it', async () => {
    const text = 'Rent 1,250 Deposit 2,500 Parking 120 Storage 45';
    const { pages, notes } = await read(
      [page(1, text), page(2, text)],
      () =>
        new Map([
          [
            1,
            '| Rent | 1,250 |\n| --- | --- |\n| Deposit | 2,500 |\n| Parking | 120 |\n| Storage | 45 |',
          ],
          [2, 'Rent 1,520 Deposit 2,500 Parking 120 Storage 45'],
        ]),
    );
    expect(pages[0]?.text).toContain('| Deposit | 2,500 |');
    expect(pages[1]?.text).toBe(text);
    expect(notes).toEqual(['Page 2: complicated tables here may not have been read correctly.']);
  });

  it('splits a request that cannot be answered, to lose only the page that causes it', async () => {
    const { sent, pages, notes } = await read(
      [1, 2, 3, 4].map((n) => page(n)),
      (numbers) => {
        if (numbers.includes(3)) throw new Error('invalid JSON');
        return readAll(numbers);
      },
    );
    expect(sent).toEqual([[1, 2, 3, 4], [1, 2], [3, 4], [3], [4]]);
    expect(pages.map(({ text }) => text !== '')).toEqual([true, true, false, true]);
    expect(notes).toContain('Page 3: could not be read.');
  });

  it('fails when the model is overloaded and there is nothing else to go by', async () => {
    const overloaded = () => {
      throw new AiServiceError('Gemini', 503);
    };
    await expect(read([page(1), page(2)], overloaded)).rejects.toThrow('503');
    const { pages, sent, incomplete } = await read([page(1, 'A 1 2'), page(2)], overloaded);
    expect(incomplete).toBe(true);
    expect(pages[0]?.text).toBe('A 1 2');
    expect(sent).toHaveLength(1);
  });

  it('looks at scans first when there are more pages than allowed', async () => {
    const pages = [page(1, 'A table'), page(2, 'A table'), page(3), page(4)];
    const { sent, notes } = await read(pages, readAll, 3);
    expect(sent).toEqual([[1, 3, 4]]);
    expect(notes.at(-1)).toMatch(/has 4 scanned or complicated pages. Only 3/);
  });

  it('unwraps Markdown that comes in a code block', async () => {
    const { pages } = await read([page(1)], () => new Map([[1, '```markdown\n# Title\n```']]));
    expect(pages[0]?.text).toBe('# Title');
  });
});

describe('isFaithful', () => {
  it('wants nearly all numbers and most words, counting repeated ones', () => {
    expect(isFaithful('North 10 South 10', 'North 10 South 10')).toBe(true);
    expect(isFaithful('North 10 South 12', 'North 10 South 10')).toBe(false);
    expect(isFaithful('something entirely different', 'North region total')).toBe(false);
    expect(isFaithful('anything', '')).toBe(true);
  });
});

it('writes page ranges', () => {
  expect(pageRanges([7, 2, 3, 4])).toBe('2–4, 7');
});

describe('joinContinuedTables', () => {
  const head = '| Region | 2023 | Change |\n| --- | --- | --- |';
  const first = page(1, `Intro\n\n${head}\n| North | 1,204 | 3% |`);
  const join = (text: string) => joinContinuedTables([first, page(2, text)])[1]?.text;

  it('repeats the header when a table goes on without one', () => {
    expect(join('| South | 980 | -1% |\n| --- | --- | --- |\n| East | 77 | 0% |\n\nAfter')).toBe(
      `${head}\n| South | 980 | -1% |\n| East | 77 | 0% |\n\nAfter`,
    );
  });

  it.each([
    ['the same header', `${head}\n| South | 980 | -1% |`],
    ['its own header', '| City | 2024 | Share |\n| --- | --- | --- |\n| Bern | 5 | 2% |'],
    ['other columns', '| South | 980 |\n| --- | --- |\n| East | 77 |'],
    ['text before it', 'Text\n\n| South | 980 | 1% |\n| --- | --- | --- |\n| East | 7 | 0% |'],
  ])('leaves a table alone that has %s', (_, text) => {
    expect(join(text)).toBe(text);
  });
});
