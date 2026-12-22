import { describe, expect, it } from 'vitest';
import { chunkDocument, MAX_TOKENS, TARGET_TOKENS } from '../../src/ingestion/chunker.js';

const sentence = (n: number) => `Clause ${n} says that the tenant pays the agreed amount on time.`;
const prose = (from: number, count: number) =>
  Array.from({ length: count }, (_, i) => sentence(from + i)).join(' ');
const chunk = (text: string) => chunkDocument([{ page: null, text }]);

describe('chunkDocument', () => {
  it('keeps a short document in one piece', () => {
    expect(chunkDocument([{ page: 1, text: '# Lease\n\nThe rent is due monthly.' }])).toEqual([
      {
        text: '# Lease\n\nThe rent is due monthly.',
        kind: 'text',
        sectionPath: 'Lease',
        pageStart: 1,
        pageEnd: 1,
        pageOffsets: [{ page: 1, offset: 0 }],
        tokenCount: 9,
      },
    ]);
  });

  it('returns nothing for an empty document', () => {
    expect(chunk(' \n\n ')).toEqual([]);
  });

  it('starts a new chunk at a heading and records the path to it', () => {
    const chunks = chunk(
      `# Lease\n\n## Rent\n\n${prose(0, 20)}\n\n### Late fees\n\n${prose(50, 20)}\n\n## Deposit\n\n${prose(80, 20)}`,
    );
    expect(chunks.map(({ sectionPath }) => sectionPath)).toEqual([
      'Lease > Rent',
      'Lease > Rent > Late fees',
      'Lease > Deposit',
    ]);
    expect(chunks[1]?.text.startsWith('### Late fees')).toBe(true);
  });

  it('keeps short sections together under the headings they share', () => {
    const chunks = chunk('# Lease\n\n## Rent\n\nMonthly.\n\n## Deposit\n\nTwo months.');
    expect(chunks).toHaveLength(1);
    expect(chunks[0]?.sectionPath).toBe('Lease');
    expect(chunks[0]?.text).toContain('## Deposit');
  });

  it('splits long text between sentences and repeats the end of the previous chunk', () => {
    const chunks = chunk(`# Terms\n\n${prose(0, 150)}`);
    expect(chunks.length).toBeGreaterThan(3);
    chunks.forEach(({ text, tokenCount, sectionPath }, i) => {
      expect(tokenCount).toBeLessThanOrEqual(MAX_TOKENS);
      expect(text).toMatch(/on time\.$/);
      expect(sectionPath).toBe('Terms');
      const next = chunks[i + 1];
      if (!next) return;
      expect(tokenCount).toBeGreaterThan(TARGET_TOKENS / 2);
      const [repeated] = next.text.split('\n\n');
      expect(repeated).toMatch(/^Clause/);
      expect(text.endsWith(repeated ?? '')).toBe(true);
    });
  });

  it('loses no sentence', () => {
    const paragraphs = Array.from({ length: 40 }, (_, i) => prose(i * 10, 10));
    const all = chunk(paragraphs.join('\n\n'))
      .map(({ text }) => text)
      .join('\n');
    for (let i = 0; i < 400; i++) expect(all).toContain(sentence(i));
  });

  it('does not repeat text from another section', () => {
    const [, second] = chunk(`# One\n\n${prose(0, 20)}\n\n# Two\n\n${prose(100, 20)}`);
    expect(second?.text.startsWith('# Two')).toBe(true);
  });

  it('never leaves a heading at the end of a chunk', () => {
    const chunks = chunk(`${prose(0, 8)}\n\n## Next\n\n${prose(100, 34)}`);
    expect(chunks.some(({ text }) => text.endsWith('## Next'))).toBe(false);
  });

  it('covers every page the text comes from', () => {
    const pages = [1, 2, 3].map((page) => ({ page, text: prose(page * 100, 12) }));
    const chunks = chunkDocument(pages);
    expect(chunks.map(({ pageStart, pageEnd }) => [pageStart, pageEnd])).toEqual([[1, 3]]);
    const long = chunkDocument([1, 2].map((page) => ({ page, text: prose(page * 100, 60) })));
    expect(long[0]).toMatchObject({ pageStart: 1, pageEnd: 1 });
    expect(long.at(-1)).toMatchObject({ pageStart: 2, pageEnd: 2 });
  });

  it('records where each page starts in the text', () => {
    const [chunk] = chunkDocument([
      { page: 3, text: '# Rent\n\nFirst page.' },
      { page: 4, text: 'Second page.\n\nStill the second.' },
    ]);
    expect(chunk?.pageOffsets?.map(({ page }) => page)).toEqual([3, 4]);
    expect(chunk?.text.slice(chunk.pageOffsets?.[1]?.offset)).toBe(
      'Second page.\n\nStill the second.',
    );
  });

  it('gives a table its own chunk', () => {
    const table = '| Item | Fee |\n| --- | --- |\n| Late | $50 |';
    const chunks = chunk(`Before the table.\n\n## Fees\n\n${table}\n\nAfter the table.`);
    expect(chunks.map(({ kind }) => kind)).toEqual(['text', 'table', 'text']);
    expect(chunks[1]).toMatchObject({ text: table, sectionPath: 'Fees' });
    expect(chunks[2]?.text).toBe('After the table.');
  });

  it('files a table under its caption', () => {
    const table = '| Item | Fee |\n| --- | --- |\n| Late | $50 |';
    const paths = chunk(
      `## Fees\n\n**Table 2: Late fees**\n\n${table}\n\nAn ordinary sentence.\n\n${table}`,
    ).flatMap(({ kind, sectionPath }) => (kind === 'table' ? sectionPath : []));
    expect(paths).toEqual(['Fees > Table 2: Late fees', 'Fees']);
  });

  it('files the next page of a table under the same caption', () => {
    const table = (item: string) => `| Item | Fee |\n| --- | --- |\n| ${item} | $50 |`;
    const chunks = chunkDocument([
      { page: 1, text: `Table 2: Late fees\n\n${table('Rent')}` },
      { page: 2, text: `${table('Water')}\n\nAn ordinary sentence.\n\n${table('Keys')}` },
    ]);
    const tables = chunks.filter(({ kind }) => kind === 'table');
    expect(tables.map(({ sectionPath }) => sectionPath)).toEqual([
      'Table 2: Late fees',
      'Table 2: Late fees',
      null,
    ]);
  });

  it('splits a long table between rows and repeats its header', () => {
    const head = '| Item | Description | Fee |\n| --- | --- | --- |';
    const rows = Array.from({ length: 200 }, (_, i) => `| Item ${i} | ${sentence(i)} | $${i} |`);
    const chunks = chunkDocument([{ page: 4, text: `${head}\n${rows.join('\n')}` }]);
    expect(chunks.length).toBeGreaterThan(1);
    for (const { kind, text, tokenCount, pageStart } of chunks) {
      expect({ kind, pageStart }).toEqual({ kind: 'table', pageStart: 4 });
      expect(text.startsWith(head)).toBe(true);
      expect(tokenCount).toBeLessThanOrEqual(MAX_TOKENS);
    }
    const kept = chunks.flatMap(({ text }) => text.split('\n').slice(2));
    expect(kept).toEqual(rows);
  });

  it.each([
    ['without sentences', 'word '.repeat(5000)],
    ['without spaces', 'x'.repeat(20_000)],
    ['in Chinese', '租客应按时支付租金'.repeat(800)],
    ['in one huge table row', `| a |\n| --- |\n| ${'word '.repeat(5000)} |`],
    ['with a huge table header', `| ${'word '.repeat(5000)} |\n| --- |\n| a |`],
    ['made of headings', '# Heading with some words\n'.repeat(400)],
  ])('stays within the limit for text %s', (_, text) => {
    const chunks = chunk(text);
    expect(chunks.length).toBeGreaterThan(1);
    for (const { tokenCount } of chunks) expect(tokenCount).toBeLessThanOrEqual(MAX_TOKENS);
  });

  it('does not mistake comments in code for headings', () => {
    const [only] = chunk('```\n# not a heading\n\n| not | a table |\n```');
    expect(only).toMatchObject({ kind: 'text', sectionPath: null });
  });
});
