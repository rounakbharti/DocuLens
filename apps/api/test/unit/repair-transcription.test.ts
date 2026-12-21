import { describe, expect, it } from 'vitest';
import { layOutPage, placeInColumns } from '../../src/ingestion/extract/pdf-layout.js';
import { repairTranscription } from '../../src/ingestion/extract/repair-transcription.js';

const head = '| Region | 2023 | 2024 | Total |\n| --- | --- | --- | --- |';

describe('repairTranscription', () => {
  it('moves values back to their columns', () => {
    const placed = [
      ['North', '10', '20', '30'],
      ['South', '40', '', '60'],
      ['East', '', '80', '90'],
    ];
    const table = `${head}\n| North | 10 | 20 | 30 |\n| South (estimate) | 40 | 60 | |\n| East | | 80 | 90 |`;
    expect(repairTranscription(table, placed)).toBe(
      `${head}\n| North | 10 | 20 | 30 |\n| South (estimate) | 40 |  | 60 |\n| East |  | 80 | 90 |`,
    );
  });

  it.each([
    [
      'two rows on the page have the same values in other columns',
      [
        ['A', '1', '2', ''],
        ['B', '1', '', '2'],
      ],
    ],
    ['the page has other values', [['A', '1', '', '3']]],
    ['the page has other columns', [['A', '1', '', '', '2']]],
    ['nothing is known about the page', []],
  ])('leaves a row alone when %s', (_, placed) => {
    const table = `${head}\n| A | 1 | 2 | |`;
    expect(repairTranscription(table, placed)).toBe(table);
  });

  it('combines a header that was written as two rows', () => {
    const table =
      '| Region | 2023 | 2023 |\n| --- | --- | --- |\n| Region | Women | Men |\n| North | 1 | 2 |';
    expect(repairTranscription(table)).toBe(
      '| Region | 2023 Women | 2023 Men |\n| --- | --- | --- |\n| North | 1 | 2 |',
    );
    const text = '| Name | Role |\n| --- | --- |\n| Kim | Editor |';
    expect(repairTranscription(text)).toBe(text);
  });

  it('adds the line below the header when it was left out', () => {
    expect(
      repairTranscription('Text\n\n| | 2023 | 2023 |\n| Region | Women | Men |\n| North | 1 | 2 |'),
    ).toBe('Text\n\n| Region | 2023 Women | 2023 Men |\n| --- | --- | --- |\n| North | 1 | 2 |');
    expect(repairTranscription('| Only one row |')).toBe('| Only one row |');
  });

  it('joins a row that has a line break in a cell', () => {
    const rest = '| --- | --- |\n| South | 2 |';
    expect(repairTranscription(`| Region | Sum |\n${rest}\n| East<br>\n(estimate) | 3 |`)).toBe(
      `| Region | Sum |\n${rest}\n| East (estimate) | 3 |`,
    );
  });

  it('removes line breaks in cells and uses the heading levels of the PDF', () => {
    expect(repairTranscription('# Fees\n\n| A<br>(b) | c |', [], '## Fees\n\ntext')).toBe(
      '## Fees\n\n| A (b) | c |',
    );
  });
});

describe('placeInColumns', () => {
  const line = (y: number, ...cells: [text: string, x: number][]) =>
    cells.map(([text, x]) => ({ text, x, y, width: text.length * 5, size: 10 }));

  it('finds the empty cells of a table from where its values are', () => {
    const layout = layOutPage(
      [
        ...line(100, ['North', 50], ['1,000', 200], ['20', 315], ['3', 420]),
        ...line(115, ['South', 50], ['4', 220], ['5,000', 300], ['600', 410]),
        ...line(130, ['East', 50], ['7', 220], ['8', 320], ['9', 420]),
        ...line(145, ['West', 50], ['10', 215], ['1,200', 400]),
      ],
      600,
    );
    expect(placeInColumns(layout)[3]).toEqual(['West', '10', '', '1,200']);
  });
});
