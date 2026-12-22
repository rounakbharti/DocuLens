import { markdownTable } from './markdown-table.js';

// Turns positioned pieces of text into Markdown. PDFs don't store lines, paragraphs, columns or
// headings, so all of them are worked out from where the text is and how large it is.

/** A piece of text. The origin is the top left corner of the page and `y` is the baseline. */
export interface TextItem {
  text: string;
  x: number;
  y: number;
  width: number;
  size: number;
}

export interface Line {
  /** Parts separated by wide gaps, which is how table cells look. */
  cells: { text: string; x: number; right: number }[];
  x: number;
  right: number;
  y: number;
  size: number;
}

export interface PageLayout {
  width: number;
  lines: Line[];
}

const lineText = (line: Line) => line.cells.map((cell) => cell.text).join(' ');

const median = (values: number[]) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

/** Joins the items of one line, starting a new cell at each wide gap. */
function toLine(items: TextItem[]): Line {
  const sorted = [...items].sort((a, b) => a.x - b.x);
  const cells: Line['cells'] = [];
  let end = -Infinity;
  for (const { text, x, width, size } of sorted) {
    const gap = x - end;
    const cell = cells.at(-1);
    if (!cell || gap > size * 1.5) cells.push({ text, x, right: x + width });
    else {
      cell.text += gap > size * 0.15 && !/\s$/.test(cell.text) ? ` ${text}` : text;
      cell.right = Math.max(cell.right, x + width);
    }
    end = Math.max(end, x + width);
  }
  return {
    cells: cells.map((cell) => ({ ...cell, text: cell.text.trim() })),
    x: sorted[0]?.x ?? 0,
    right: end,
    y: median(items.map((item) => item.y)),
    size: Math.max(...items.map((item) => item.size)),
  };
}

function groupIntoLines(items: TextItem[]): Line[] {
  const groups: { y: number; items: TextItem[] }[] = [];
  for (const item of [...items].sort((a, b) => a.y - b.y)) {
    const group = groups.at(-1);
    // Superscripts and subscripts sit slightly off the baseline of their line.
    if (group && item.y - group.y < item.size * 0.5) group.items.push(item);
    else groups.push({ y: item.y, items: [item] });
  }
  return groups.map((group) => toLine(group.items));
}

const MIN_COLUMN_LINES = 6;
const MIN_COLUMN_CHARS = 25;

interface Band {
  lines: Line[];
  /** How many of the lines are in two columns. */
  columnLines: number;
}

/**
 * Reads a page that may have two columns with `gutter` between them. Text across the gutter, such
 * as a title or a normal paragraph, divides the page into bands. In a band with prose on both
 * sides, the left column comes before the right one. Tables have empty strips too, but their
 * cells are short.
 */
function readBands(items: TextItem[], gutter: number): Band {
  const crosses = (item: TextItem) => item.x < gutter - 2 && item.x + item.width > gutter + 2;
  const spanning = items.filter(crosses);
  const isFull = (item: TextItem) =>
    spanning.some((other) => Math.abs(other.y - item.y) < item.size * 0.5);
  const full = groupIntoLines(items.filter(isFull));
  const others = items.filter((item) => !isFull(item));
  const isColumn = (lines: Line[]) =>
    lines.length >= MIN_COLUMN_LINES &&
    median(lines.map((line) => lineText(line).length)) >= MIN_COLUMN_CHARS;

  const result: Band = { lines: [], columnLines: 0 };
  let top = -Infinity;
  for (const divider of [...full, undefined]) {
    const bottom = divider?.y ?? Infinity;
    const band = others.filter((item) => item.y > top && item.y <= bottom);
    const left = groupIntoLines(band.filter((item) => item.x < gutter - 2));
    const right = groupIntoLines(band.filter((item) => item.x >= gutter - 2));
    if (isColumn(left) && isColumn(right)) {
      result.lines.push(...left, ...right);
      result.columnLines += left.length + right.length;
    } else {
      result.lines.push(...groupIntoLines(band));
    }
    if (divider) result.lines.push(divider);
    top = bottom;
  }
  return result;
}

/** Arranges a page's text into lines, in the order a person would read them. */
export function layOutPage(items: TextItem[], width: number): PageLayout {
  const visible = items.filter((item) => item.text.trim() !== '');
  let best: Band = { lines: groupIntoLines(visible), columnLines: 0 };
  // The gutter is usually in the middle, so nearby positions only win if they fit more lines.
  for (let offset = 0; offset < width * 0.12; offset += 3) {
    for (const gutter of [width / 2 - offset, width / 2 + offset]) {
      const candidate = readBands(visible, gutter);
      if (candidate.columnLines > best.columnLines) best = candidate;
    }
  }
  return { width, lines: best.lines };
}

/** From how many cells on a line looks like a row of a table. */
const TABLE_CELLS = 3;
const EDGE_LINES = 2;

/** Removes headers and footers: lines at the edge of a page that most of the pages share. */
export function stripRepeatedEdges(pages: PageLayout[]): PageLayout[] {
  if (pages.length < 3) return pages;
  // Page numbers differ from page to page, so all numbers count as the same.
  const key = (line: Line) => lineText(line).replace(/\d+/g, '#').replace(/\s+/g, ' ');
  const edges = ({ lines }: PageLayout) => {
    const byPosition = [...lines].sort((a, b) => a.y - b.y);
    return new Set([...byPosition.slice(0, EDGE_LINES), ...byPosition.slice(-EDGE_LINES)]);
  };

  const counts = new Map<string, number>();
  for (const page of pages) {
    for (const text of new Set([...edges(page)].map(key))) {
      counts.set(text, (counts.get(text) ?? 0) + 1);
    }
  }
  return pages.map((page) => {
    const edge = edges(page);
    const repeated = (line: Line) =>
      edge.has(line) && (counts.get(key(line)) ?? 0) > pages.length / 2;
    return { ...page, lines: page.lines.filter((line) => !repeated(line)) };
  });
}

/**
 * The size most of the document's text is set in. Tables are often in smaller print, and next to
 * long ones, normal paragraphs would look like headings. So they only count if there is nothing else.
 */
export function bodySize(pages: PageLayout[]): number {
  const lines = pages.flatMap((page) => page.lines);
  const prose = lines.filter((line) => line.cells.length < TABLE_CELLS);
  const characters = new Map<number, number>();
  for (const line of prose.length > 0 ? prose : lines) {
    const size = Math.round(line.size * 2) / 2;
    characters.set(size, (characters.get(size) ?? 0) + lineText(line).length);
  }
  return [...characters].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
}

function headingLevel(line: Line, body: number): number | undefined {
  const text = lineText(line);
  if (text.length > 150 || !/\p{L}/u.test(text)) return undefined;
  const ratio = line.size / body;
  if (ratio >= 1.6) return 1;
  if (ratio >= 1.3) return 2;
  return ratio >= 1.12 ? 3 : undefined;
}

const TABLE_ROWS = 3;
const BULLET = /^[•◦▪‣●○■∙·–]\s*/;
const LIST_ITEM = /^(-|\(?(\d{1,3}|[a-z]|[ivx]{2,4})[.)])\s/i;

/** Whether a page has next to no text, like a scan. */
export const isSparse = ({ lines }: PageLayout) =>
  lines.reduce((sum, line) => sum + lineText(line).length, 0) < 50;

/** Consecutive lines from `start` with the same number of cells, when there are enough of them. */
function tableAt(lines: Line[], start: number): Line[] | undefined {
  const columns = lines[start]?.cells.length ?? 0;
  if (columns < TABLE_CELLS) return undefined;
  let end = start;
  while (lines[end]?.cells.length === columns) end++;
  return end - start >= TABLE_ROWS ? lines.slice(start, end) : undefined;
}

/**
 * Whether a page has a table that can't be rebuilt from the position of its text alone, because of
 * empty or merged cells or text that wraps. A regular grid is not a problem.
 */
export function hasIrregularTable({ lines }: PageLayout): boolean {
  if (lines.filter((line) => line.cells.length >= TABLE_CELLS).length < TABLE_ROWS) return false;
  let previousEnd: number | undefined;
  for (let i = 0; i < lines.length; i++) {
    const table = tableAt(lines, i);
    if (!table) {
      if ((lines[i]?.cells.length ?? 0) >= TABLE_CELLS) return true;
      continue;
    }
    const end = i + table.length;
    // A last row with fewer cells, or a header above that covers several columns.
    if (lines[end]?.cells.length === 2) return true;
    const above = lines[i - 1];
    const [first] = table;
    if (above && first && first.y - above.y < first.size * 2.5) {
      if (above.cells.length === 2 || above.x >= (first.cells[1]?.x ?? 0) - first.size) return true;
    }
    // Lines in between that belong to a cell.
    if (previousEnd !== undefined && i - previousEnd <= 2) return true;
    previousEnd = end;
    i = end - 1;
  }
  return false;
}

/**
 * The rows of a page's tables with an empty string for every empty cell. The rows without empty
 * cells show where the columns are. Returns nothing if the columns can't be told apart.
 */
export function placeInColumns({ lines }: PageLayout): string[][] {
  const rows = lines.filter((line) => line.cells.length >= TABLE_CELLS);
  const count = Math.max(0, ...rows.map((row) => row.cells.length));
  const full = rows.filter((row) => row.cells.length === count);
  if (full.length < TABLE_ROWS) return [];
  const columns = Array.from({ length: count }, (_, i) => ({
    left: Math.min(...full.map((row) => row.cells[i]?.x ?? 0)),
    right: Math.max(...full.map((row) => row.cells[i]?.right ?? 0)),
  }));
  if (columns.some((column, i) => column.left <= (columns[i - 1]?.right ?? -Infinity))) return [];

  return rows.flatMap((row) => {
    const placed = Array<string>(count).fill('');
    for (const cell of row.cells) {
      const matches = columns.flatMap((column, i) =>
        cell.x <= column.right && cell.right >= column.left ? i : [],
      );
      const [index] = matches;
      if (index === undefined || matches.length > 1 || placed[index] !== '') return [];
      placed[index] = cell.text;
    }
    return [placed];
  });
}

/** Whether a sentence ends well before the edge that the lines around it reach. */
function endsEarly(line: Line, lines: Line[]): boolean {
  const aligned = lines.filter((other) => Math.abs(other.x - line.x) < line.size);
  const edge = Math.max(...aligned.map((other) => other.right));
  return /[.:;!?]$/.test(lineText(line)) && line.right < line.x + (edge - line.x) * 0.8;
}

/** Such as "Table 4. Pumping stations". Without a number, it could be any sentence. */
const CAPTION = /^(?:table|tab\.|schedule|exhibit|appendix|figure)\s+[\w.-]*\d/i;

export function toMarkdown({ lines }: PageLayout, body: number): string {
  const steps = lines.slice(1).map((line, i) => line.y - (lines[i]?.y ?? 0));
  const spacing = median(steps.filter((step) => step > 0 && step < body * 3)) || body * 1.2;

  const blocks: { kind: 'text' | 'list' | 'table' | number; text: string }[] = [];
  let previous: Line | undefined;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] as Line;
    const table = tableAt(lines, i);
    if (table) {
      blocks.push({
        kind: 'table',
        text: markdownTable(table.map((row) => row.cells.map((cell) => cell.text))),
      });
      i += table.length - 1;
      previous = lines[i];
      continue;
    }

    const step = line.y - (previous?.y ?? 0);
    const text = lineText(line).replace(BULLET, '- ');
    const level = headingLevel(line, body);
    const last = blocks.at(-1);
    const startsItem = LIST_ITEM.test(text);
    // Often as close to the paragraph above as the lines of that paragraph are to each other.
    const isCaption =
      CAPTION.test(text) &&
      tableAt(lines, i + 1) !== undefined &&
      previous !== undefined &&
      /[.:;!?]$/.test(lineText(previous));
    // A step back up the page is the top of the next column, where a paragraph may continue.
    const continues = last !== undefined && step < Math.max(spacing * 1.4, line.size * 1.3);

    if (level) {
      if (continues && last.kind === level) last.text += ` ${text}`;
      else blocks.push({ kind: level, text });
    } else if (continues && startsItem && last.kind === 'list') {
      last.text += `\n${text}`;
    } else if (
      continues &&
      !startsItem &&
      !isCaption &&
      (last.kind === 'text' || last.kind === 'list')
    ) {
      // A hyphen before a lowercase letter almost always comes from breaking a word.
      if (/\p{Ll}-$/u.test(last.text) && /^\p{Ll}/u.test(text)) {
        last.text = last.text.slice(0, -1) + text;
      } else {
        // Lists don't always have bullets that can be read, but their items stay on their own line.
        last.text += previous && endsEarly(previous, lines) ? `\n${text}` : ` ${text}`;
      }
    } else {
      blocks.push({ kind: startsItem ? 'list' : 'text', text });
    }
    previous = line;
  }

  return blocks
    .map(({ kind, text }) => (typeof kind === 'number' ? `${'#'.repeat(kind)} ${text}` : text))
    .join('\n\n');
}
