import { isTableRow, isTableSeparator, tableCells } from './markdown-table.js';

// Corrects mistakes that models tend to make when they transcribe a page. The numbers are usually
// right, but next to an empty cell they can end up in the wrong column. Where the PDF has text, its
// position on the page tells which column each number belongs to.

const hasDigit = (text: string) => /\d/.test(text);

const toRow = (cells: string[]) => `| ${cells.join(' | ')} |`;

/** Joins the parts of a row that has a line break in one of its cells. */
function joinRows(lines: string[]): string[] {
  const result: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    const next = lines[i + 1] ?? '';
    const isCut = /^\s*\|.*[^|\s]\s*$/.test(line) && /^\s*[^|\s].*\|\s*$/.test(next);
    result.push(isCut ? `${line.trimEnd()} ${next.trimStart()}` : line);
    if (isCut) i++;
  }
  return result;
}

/** Adds the line below a table's header where it is missing. Without it, the rows are just text. */
function addSeparators(lines: string[]): string[] {
  return lines.flatMap((line, i) => {
    const next = lines[i + 1] ?? '';
    const isFirst = isTableRow(line) && !isTableRow(lines[i - 1] ?? '');
    if (!isFirst || !isTableRow(next) || isTableSeparator(next) || isTableSeparator(line))
      return line;
    const columns = tableCells(line).length;
    if (tableCells(next).length !== columns) return line;
    return [line, toRow(Array<string>(columns).fill('---'))];
  });
}

/** Combines a header that was written as two rows, such as "2024" above "Women". */
function mergeHeader(header: string[], below: string[]): string[] | undefined {
  const names = header.filter((cell) => cell !== '');
  const isAmbiguous = new Set(names).size < names.length;
  if (!isAmbiguous || below.length !== header.length || below.some(hasDigit)) return undefined;
  if (below[0] && header[0] && below[0] !== header[0]) return undefined;
  return header.map((cell, i) => {
    const name = below[i] ?? '';
    return cell === name || name === '' ? cell : `${cell} ${name}`.trim();
  });
}

/** The numbers of a row, without its label in the first column. */
const numbersOf = (cells: string[]) =>
  cells.slice(1).filter((cell) => cell !== '' && hasDigit(cell));

/** Moves the values of a row to the columns they have on the page. */
function alignRow(cells: string[], placed: string[][]): string[] {
  const numbers = numbersOf(cells);
  // Other values can't be told apart from text that merely continues.
  if (numbers.length < 2 || numbers.length !== cells.slice(1).filter(Boolean).length) return cells;
  const matches = placed.filter(
    (row) => row.length === cells.length && numbersOf(row).join('|') === numbers.join('|'),
  );
  const [match] = matches;
  if (!match || matches.some((row) => row.slice(1).join('|') !== match.slice(1).join('|'))) {
    return cells;
  }
  return [cells[0] ?? '', ...match.slice(1)];
}

/**
 * Tidies the tables and headings of a transcribed page. `placed` has the rows of the page's tables
 * with every value in its column, and `embedded` the Markdown made from the text in the PDF.
 */
export function repairTranscription(
  markdown: string,
  placed: string[][] = [],
  embedded = '',
): string {
  // The size of a heading is measured in the PDF, whereas a model only sees one page.
  const levels = new Map(
    [...embedded.matchAll(/^(#{1,6}) (.+)$/gm)].map(([, marks = '', title = '']) => [title, marks]),
  );
  const lines = addSeparators(joinRows(markdown.replace(/ *<br ?\/?> */gi, ' ').split('\n')));
  const result: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    const next = lines[i + 1] ?? '';
    if (isTableRow(line) && isTableSeparator(next)) {
      const merged =
        isTableRow(lines[i + 2] ?? '') &&
        mergeHeader(tableCells(line), tableCells(lines[i + 2] ?? ''));
      result.push(merged ? toRow(merged) : line, next);
      i += merged ? 2 : 1;
    } else if (isTableRow(line)) {
      const cells = tableCells(line);
      const aligned = alignRow(cells, placed);
      result.push(aligned === cells ? line : toRow(aligned));
    } else {
      const [, title = ''] = /^#{1,6} (.+)$/.exec(line) ?? [];
      const marks = levels.get(title);
      result.push(marks ? `${marks} ${title}` : line);
    }
  }
  return result.join('\n');
}
