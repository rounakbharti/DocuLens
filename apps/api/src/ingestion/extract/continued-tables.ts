import type { ExtractedPage } from './index.js';

const isRow = (line: string | undefined) => line !== undefined && /^\s*\|/.test(line);
const isSeparator = (line: string | undefined) =>
  line !== undefined && /^\s*\|(\s*:?-+:?\s*\|)+\s*$/.test(line);

const cellsOf = (row: string) =>
  row
    .trim()
    .replace(/^\||\|$/g, '')
    .split(/(?<!\\)\|/)
    .map((cell) => cell.replace(/[*_]/g, '').trim());

type Kind = 'empty' | 'year' | 'number' | 'text';

function kindOf(cell: string): Kind {
  if (cell === '') return 'empty';
  // Years are often headers, while other numbers hardly ever are.
  if (/^(19|20)\d\d$/.test(cell)) return 'year';
  return /^[^\p{L}\d]*\d[\d.,\s]*[^\p{L}\d]*$/u.test(cell) ? 'number' : 'text';
}

/** Whether a row looks like more data of a table rather than the header of another one. */
function continues(row: string, previous: string): boolean {
  const kinds = cellsOf(row).map(kindOf);
  const expected = cellsOf(previous).map(kindOf);
  return (
    kinds.length === expected.length &&
    kinds.includes('number') &&
    kinds.every((kind, i) => kind === expected[i] || kind === 'empty' || expected[i] === 'empty')
  );
}

/**
 * Gives a table that runs over several pages its header on each of them. The header is usually
 * printed only once, so that the first row of the next page would pass for one.
 */
export function joinContinuedTables(pages: ExtractedPage[]): ExtractedPage[] {
  const result: ExtractedPage[] = [];
  for (const page of pages) {
    const above = result.at(-1)?.text.split('\n') ?? [];
    const lines = page.text.split('\n');
    const [first = '', second] = lines;
    const start = above.findLastIndex((line) => !isRow(line)) + 1;
    const [header, separator] = above.slice(start);
    const last = above.at(-1);
    const isContinued =
      isRow(first) &&
      isSeparator(second) &&
      header !== undefined &&
      isSeparator(separator) &&
      above.length - start > 2 &&
      last !== undefined &&
      first !== header &&
      continues(first, last);
    result.push(
      isContinued
        ? { ...page, text: [header, separator, first, ...lines.slice(2)].join('\n') }
        : page,
    );
  }
  return result;
}
