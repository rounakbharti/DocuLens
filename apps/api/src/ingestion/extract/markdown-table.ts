const cell = (text: string) => text.replace(/\s+/g, ' ').trim().replaceAll('|', '\\|');

/** Renders rows as a Markdown table, using the first one as the header. */
export function markdownTable(rows: string[][]): string {
  const columns = Math.max(0, ...rows.map((row) => row.length));
  if (columns === 0) return '';
  const line = (cells: string[]) => `| ${cells.join(' | ')} |`;
  const [header, ...body] = rows.map((row) =>
    line(Array.from({ length: columns }, (_, i) => cell(row[i] ?? ''))),
  );
  return [header, line(Array<string>(columns).fill('---')), ...body].join('\n');
}
