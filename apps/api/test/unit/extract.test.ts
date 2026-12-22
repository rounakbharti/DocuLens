import { FILE_TYPES } from '@doculens/shared';
import { describe, expect, it } from 'vitest';
import { cleanText } from '../../src/ingestion/extract/clean-text.js';
import { extractText } from '../../src/ingestion/extract/index.js';
import { makeDocx, makePdf, makeScan, type PdfText } from '../fixtures/files.js';

const LEFT = 72;
/** Consecutive lines of text, `step` points apart. */
const lines = (texts: string[], { x = LEFT, y = 100, size = 12, step = 14 } = {}): PdfText[] =>
  texts.map((text, i) => ({ text, x, y: y + i * step, size }));

const readPdf = (...pages: PdfText[][]) => extractText(FILE_TYPES.pdf, makePdf(pages));

describe('cleanText', () => {
  it('replaces ligatures and odd spaces but keeps the meaning of the characters', () => {
    expect(cleanText('ef\ufb01cient\u00a0 use of 10² m\u00ad²')).toBe('efficient use of 10² m²');
  });

  it('removes characters Postgres cannot store', () => {
    expect(cleanText('a\u0000b\r\nc\n\n\n\nd')).toBe('ab\nc\n\nd');
  });
});

describe('PDF extraction', () => {
  it('rebuilds lines, paragraphs and headings', async () => {
    const [page] = await readPdf([
      { text: 'Lease agreement', x: LEFT, y: 60, size: 24 },
      ...lines(['The tenant pays', 'the rent monthly.']),
      ...lines(['A new paragraph', 'starts here.'], { y: 150 }),
    ]);
    expect(page).toMatchObject({ page: 1, complex: false });
    expect(page?.text).toBe(
      '# Lease agreement\n\nThe tenant pays the rent monthly.\n\nA new paragraph starts here.',
    );
  });

  it('does not take text for headings when most of the page is a table in small print', async () => {
    const rows = Array.from({ length: 12 }, (_, i) =>
      [`Town number ${i}`, 'Northern region', `${i}.5 percent`].map((text, column) => ({
        text,
        x: LEFT + column * 150,
        y: 200 + i * 14,
        size: 9,
      })),
    );
    const [page] = await readPdf([
      { text: 'Towns', x: LEFT, y: 60, size: 20 },
      ...lines(['The rate differs between towns.']),
      ...rows.flat(),
    ]);
    expect(page?.text).toMatch(/^# Towns\n\nThe rate differs between towns\.\n\n\| Town number 0/);
  });

  it('joins the pieces of a line whatever order they are stored in', async () => {
    const [page] = await readPdf([
      { text: 'monthly.', x: 160, y: 100 },
      { text: 'Rent is due', x: LEFT, y: 100 },
    ]);
    expect(page?.text).toContain('Rent is due monthly.');
  });

  it('joins words that were hyphenated at the end of a line', async () => {
    const [page] = await readPdf(
      lines(['Payments are non-refundable and the agree-', 'ment ends in the year 2020-', '2021.']),
    );
    expect(page?.text).toBe(
      'Payments are non-refundable and the agreement ends in the year 2020- 2021.',
    );
  });

  it('removes headers and footers that repeat, with their page numbers', async () => {
    const pages = await readPdf(
      ...['first', 'second', 'third'].map((name, i) => [
        { text: 'Acme Ltd - Confidential', x: LEFT, y: 30 },
        { text: `The ${name} page has its own text.`, x: LEFT, y: 300 },
        { text: `Page ${i + 1} of 3`, x: 280, y: 760 },
      ]),
    );
    expect(pages.map(({ page, text }) => [page, text])).toEqual([
      [1, 'The first page has its own text.'],
      [2, 'The second page has its own text.'],
      [3, 'The third page has its own text.'],
    ]);
  });

  it('reads two columns one after the other', async () => {
    const column = (name: string) =>
      Array.from({ length: 12 }, (_, i) => `${name} column has this as line ${i}`);
    const [page] = await readPdf([
      { text: 'A title that is wide enough to run across both of the columns', x: 90, y: 60 },
      ...lines(column('Left'), { x: 60, size: 10 }),
      ...lines(column('Right'), { x: 330, size: 10 }),
    ]);
    const text = page?.text ?? '';
    expect(text.indexOf('A title')).toBe(text.startsWith('#') ? text.indexOf('A') : 0);
    expect(text.indexOf('Left column has this as line 11')).toBeLessThan(
      text.indexOf('Right column has this as line 0'),
    );
  });

  it('reads columns that take up only part of the page', async () => {
    const wide = 'This paragraph runs across the whole page before the columns start here.';
    const column = (name: string) =>
      Array.from({ length: 8 }, (_, i) => `${name} column has this as line ${i}`);
    const [page] = await readPdf([
      ...lines(Array<string>(10).fill(wide)),
      ...lines(column('Left'), { x: 72, y: 300, size: 10 }),
      ...lines(column('Right'), { x: 330, y: 300, size: 10 }),
    ]);
    expect(page?.text).toMatch(/whole page[^]*Left[^]*line 7 Right column has this as line 0/);
  });

  it('keeps short items on their own lines, and words that look like list numbers in place', async () => {
    const [page] = await readPdf(
      lines([
        'The landlord will not withhold permission without a good rea-',
        'son. The tenant agrees to that.',
        'Keep every receipt.',
      ]),
    );
    expect(page?.text).toBe(
      'The landlord will not withhold permission without a good reason. The tenant agrees to that.\nKeep every receipt.',
    );
  });

  it('turns aligned rows into a table', async () => {
    const rows = [
      ['Item', 'Quantity', 'Price'],
      ['Desk', '2', '$300'],
      ['Chair', '4', '$120'],
    ];
    const [page] = await readPdf([
      { text: 'Everything below was delivered on time.', x: LEFT, y: 60 },
      ...rows.flatMap((row, i) =>
        row.map((text, column) => ({ text, x: LEFT + column * 150, y: 120 + i * 16 })),
      ),
    ]);
    expect(page?.complex).toBe(false);
    expect(page?.text).toContain(
      '| Item | Quantity | Price |\n| --- | --- | --- |\n| Desk | 2 | $300 |\n| Chair | 4 | $120 |',
    );
  });

  it('keeps the caption of a table apart from the paragraph above it', async () => {
    const rows = [
      ['Station', 'District', 'Downtime'],
      ['Mallow Bridge', 'North', '24'],
      ['Marten Beck', 'West', '61'],
    ];
    const table = rows.flatMap((row, i) =>
      row.map((text, column) => ({ text, x: LEFT + column * 150, y: 128 + i * 14 })),
    );
    const above = (...texts: string[]) => [...lines(texts), ...table];
    const [captioned] = await readPdf(
      above('The table lists every station.', 'Table 4. Pumping stations in 2025'),
    );
    expect(captioned?.text).toMatch(
      /^The table lists every station\.\n\nTable 4\. Pumping stations in 2025\n\n\| Station/,
    );
    const [mentioned] = await readPdf(
      above('Every station we have is listed in', 'Table 4 below.'),
    );
    expect(mentioned?.text).toMatch(/^Every station we have is listed in Table 4 below\.\n\n\|/);
  });

  it.each([
    [
      'cells are missing',
      [
        ['A', '1', '2'],
        ['B', '3'],
        ['C', '4', '5'],
        ['D', '6', '7'],
      ],
    ],
    [
      'a header covers several columns',
      [
        ['', 'Total'],
        ['X', 'Y', 'Z'],
        ['A', '1', '2'],
        ['B', '3', '4'],
      ],
    ],
    [
      'text wraps',
      [
        ['A', '1', '2'],
        ['B', '3', '4'],
        ['C', '5', '6'],
        ['(estimated)'],
        ['D', '7', '8'],
        ['E', '9', '10'],
        ['F', '11', '12'],
      ],
    ],
  ])('marks a table as complicated when %s', async (_, rows) => {
    const [page] = await readPdf([
      { text: 'Everything below was delivered on time, as agreed before.', x: LEFT, y: 60 },
      ...rows.flatMap((row, i) =>
        row.flatMap((text, column) =>
          text ? { text, x: LEFT + column * 150, y: 120 + i * 16 } : [],
        ),
      ),
    ]);
    expect(page?.complex).toBe(true);
  });

  it('tells scanned pages from empty ones', async () => {
    const pages = await extractText(FILE_TYPES.pdf, await makeScan(['scan', 'empty']));
    expect(pages).toEqual([
      { page: 1, text: '', complex: true },
      { page: 2, text: '', complex: false },
    ]);
  });
});

describe('Word extraction', () => {
  const p = (text: string, style = '') =>
    `<w:p>${style && `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>`}<w:r><w:t>${text}</w:t></w:r></w:p>`;
  const row = (...cells: string[]) =>
    `<w:tr>${cells.map((text) => `<w:tc>${p(text)}</w:tc>`).join('')}</w:tr>`;

  it('keeps headings, tables and characters that mean something in Markdown', async () => {
    const body =
      p('Fees', 'Heading1') +
      p('See clause_4 [draft].') +
      `<w:tbl>${row('Item', 'Fee')}${row('Late | missed', '$50')}</w:tbl>`;
    expect(await extractText(FILE_TYPES.docx, makeDocx('', body))).toEqual([
      {
        page: null,
        complex: false,
        text: '# Fees\n\nSee clause_4 [draft].\n\n| Item | Fee |\n| --- | --- |\n| Late \\| missed | $50 |',
      },
    ]);
  });

  it('explains when the document is damaged or empty', async () => {
    await expect(extractText(FILE_TYPES.docx, Buffer.from('PK'))).rejects.toThrow(/damaged/);
    await expect(extractText(FILE_TYPES.docx, makeDocx(''))).rejects.toThrow(/no text/);
  });
});
