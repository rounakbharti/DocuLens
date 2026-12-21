// Corrects mistakes that models tend to make when they transcribe a page. The numbers are usually
// right, but next to an empty cell they can end up in the wrong column. Where the PDF has text, its
// position on the page tells which column each number belongs to.

const isRow = (line: string) => /^\s*\|.*\|\s*$/.test(line);
const isSeparator = (line: string) => /^\s*\|(\s*:?-+:?\s*\|)+\s*$/.test(line);
const hasDigit = (text: string) => /\d/.test(text);

const cellsOf = (row: string) =>
  row
    .trim()
    .slice(1, -1)
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim());
const toRow = (cells: string[]) => `| ${cells.join(' | ')} |`;

/** Adds the line below a table's header where it is missing. Without it, the rows are just text. */
function addSeparators(lines: string[]): string[] {
  return lines.flatMap((line, i) => {
    const next = lines[i + 1] ?? '';
    const isFirst = isRow(line) && !isRow(lines[i - 1] ?? '');
    if (!isFirst || !isRow(next) || isSeparator(next) || isSeparator(line)) return line;
    const columns = cellsOf(line).length;
    if (cellsOf(next).length !== columns) return line;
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
  const lines = addSeparators(markdown.replace(/ *<br ?\/?> */gi, ' ').split('\n'));
  const result: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    const next = lines[i + 1] ?? '';
    if (isRow(line) && isSeparator(next)) {
      const merged =
        isRow(lines[i + 2] ?? '') && mergeHeader(cellsOf(line), cellsOf(lines[i + 2] ?? ''));
      result.push(merged ? toRow(merged) : line, next);
      i += merged ? 2 : 1;
    } else if (isRow(line)) {
      const cells = cellsOf(line);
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
