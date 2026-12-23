import type { ReactNode } from 'react';

interface Range {
  start: number;
  end: number;
}

const markStyle = 'rounded-sm bg-mark box-decoration-clone text-mark-ink';

/** Where the quoted parts are. They are in order, and copied from the passage word for word. */
function findQuote(text: string, quote: string | undefined): Range[] {
  const ranges: Range[] = [];
  for (const part of quote?.split(' … ') ?? []) {
    const start = text.indexOf(part, ranges.at(-1)?.end ?? 0);
    if (start !== -1) ranges.push({ start, end: start + part.length });
  }
  return ranges;
}

interface Cell extends Range {
  text: string;
}

/** The cells of each row, or undefined if the text is not a Markdown table. */
export function parseTable(text: string): Cell[][] | undefined {
  const lines = text.split('\n');
  if (!/^\s*\|(\s*:?-+:?\s*\|)+\s*$/.test(lines[1] ?? '')) return undefined;
  if (!lines.every((line) => /^\s*\|.*\|\s*$/.test(line))) return undefined;

  let offset = 0;
  const rows = lines.map((line) => {
    const cells: Cell[] = [];
    let start = line.indexOf('|') + 1;
    for (let i = start; i < line.length; i++) {
      if (line[i] === '\\') i++;
      else if (line[i] === '|') {
        const content = line.slice(start, i);
        const first = start + (content.length - content.trimStart().length);
        cells.push({
          text: content.trim().replaceAll('**', '').replace(/\\(.)/g, '$1'),
          start: offset + first,
          end: offset + first + content.trim().length,
        });
        start = i + 1;
      }
    }
    offset += line.length + 1;
    return cells;
  });
  return rows.filter((_, i) => i !== 1);
}

const scrollTo = (element: HTMLElement | null) => element?.scrollIntoView({ block: 'center' });

interface TableProps {
  /** The first one is the header. */
  rows: Cell[][];
  /** The parts to highlight. */
  ranges?: Range[];
  className: string;
}

export function Table({ rows: [header = [], ...rows], ranges = [], className }: TableProps) {
  const isQuoted = (cell: Cell) =>
    ranges.some((range) => cell.start < range.end && range.start < cell.end);
  const firstQuoted = [header, ...rows].flat().find(isQuoted);
  const content = (cell: Cell) =>
    isQuoted(cell) ? (
      <mark ref={cell === firstQuoted ? scrollTo : undefined} className={markStyle}>
        {cell.text}
      </mark>
    ) : (
      cell.text
    );
  return (
    <div className={`rounded-lg border border-line ${className}`}>
      <table className="w-full text-left text-ink">
        <thead className="bg-hover">
          <tr>
            {header.map((cell) => (
              <th key={cell.start} scope="col" className="px-3 py-2 align-bottom font-semibold">
                {content(cell)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((row) => (
            <tr key={row[0]?.start} className={row.some(isQuoted) ? 'bg-mark-soft' : undefined}>
              {row.map((cell) => (
                <td key={cell.start} className="px-3 py-2 align-top">
                  {content(cell)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

interface PassageProps {
  text: string;
  /** The part to highlight, with " … " where words were left out. */
  quote?: string | undefined;
}

/** A passage of a document with a quote highlighted. Tables are shown as such. */
export function Passage({ text, quote }: PassageProps) {
  const ranges = findQuote(text, quote);
  const table = parseTable(text);

  if (table) return <Table rows={table} ranges={ranges} className="overflow-x-auto" />;

  const nodes: ReactNode[] = [];
  let end = 0;
  for (const range of ranges) {
    nodes.push(
      text.slice(end, range.start),
      <mark key={range.start} ref={end === 0 ? scrollTo : undefined} className={markStyle}>
        {text.slice(range.start, range.end)}
      </mark>,
    );
    end = range.end;
  }
  return (
    <div className="rounded-xl border border-line bg-sunken p-5 font-serif text-lg leading-8 whitespace-pre-wrap text-ink">
      {nodes}
      {text.slice(end)}
    </div>
  );
}
