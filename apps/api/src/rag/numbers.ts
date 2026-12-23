import { isTableRow, isTableSeparator, tableCells } from '../ingestion/extract/markdown-table.js';

// Checks that the numbers in a sentence are in the quotes it cites. A real quote next to a wrong
// amount or date is the mistake that is easiest to miss and does the most harm.

const SMALL =
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(
    ' ',
  );
const TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const ORDINALS =
  'first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth'.split(' ');
const MONTHS =
  'january february march april may june july august september october november december'.split(
    ' ',
  );

const WORD_VALUES = new Map([
  ...SMALL.map((word, i) => [word, i] as const),
  ...TENS.map((word, i) => [word, 20 + i * 10] as const),
]);
const WORD = [...WORD_VALUES.keys()].join('|');
/** Such as "ninety", "twenty-one" and "two hundred and fifty". */
const NUMBER_WORDS = `(?:${WORD})(?:(?:[ -]|[ -]and[ -])(?:${WORD}|hundred|thousand))*`;
const UNIT =
  '(?:%|percent|per cent|(?:(?:working|business|calendar) )?(?:minute|hour|day|night|week|month|quarter|year|time)s?|dollars?|euros?|pounds?|cents?|rupees?|people|persons?|pages?)';

function valueOf(words: string): number {
  let total = 0;
  let current = 0;
  for (const word of words.split(/[ -]/)) {
    if (word === 'hundred') current = (current || 1) * 100;
    else if (word === 'thousand') {
      total += (current || 1) * 1000;
      current = 0;
    } else current += WORD_VALUES.get(word) ?? 0;
  }
  return total + current;
}

export const tidy = (text: string) =>
  text
    .normalize('NFC')
    .toLowerCase()
    .replace(/[*`_|]/g, ' ')
    // Spaces that group digits, as in 1 250.
    .replace(/(\d)[\u00a0\u202f](?=\d{3}(?!\d))/g, '$1')
    .replace(/\s+/g, ' ');

/** What digits with separators can stand for. "1.250" is 1250 in some countries and 1.25 in others. */
function readings(digits: string): string[] {
  const grouped = /^\d{1,3}([.,'’])\d{3}(?:\1\d{3})*(?:[.,]\d+)?$/.test(digits);
  const values: number[] = [];
  if (grouped) {
    const separator = /[.,'’]/.exec(digits)?.[0] ?? ',';
    values.push(Number(digits.split(separator).join('').replace(',', '.')));
  }
  if (/^\d+(?:[.,]\d+)?$/.test(digits)) values.push(Number(digits.replace(',', '.')));
  return values.map(String);
}

/** A number in digits or in words, as part of a pattern for text that has been tidied. */
export const NUMBER = `(?:\\d+(?:[.,]\\d+)*|${NUMBER_WORDS}(?!\\p{L}))`;

/** The value of a number, unless it could be read in two ways, as "1.250" can. */
export function valueOfNumber(number: string | undefined): number | undefined {
  if (number === undefined) return undefined;
  if (!/^\d/.test(number)) return valueOf(number);
  const [value, other] = readings(number);
  // In English, which the words around it are in, a comma groups the digits.
  if (value === undefined || (other !== undefined && !number.includes(','))) return undefined;
  return Number(value);
}

interface NumberFound {
  readings: string[];
}

function findDigits(text: string): NumberFound[] {
  return [...text.matchAll(/\d+(?:[.,'’]\d+)*/g)].flatMap(([digits]) => {
    const values = readings(digits);
    if (values.length > 0) return { readings: values };
    // Dates such as 01.03.2025 and section numbers such as 4.2.1.
    return digits.split(/[.,'’]/).map((part) => ({ readings: [String(Number(part))] }));
  });
}

/** Leaves out the minutes of a full hour, so that 10:00 and 10 are the same. */
const withoutFullHours = (text: string) => text.replace(/\b(\d{1,2}):00\b/g, '$1');

/** Every number that a quote can be said to contain, however it is written there. */
function numbersIn(quote: string): Set<string> {
  const text = tidy(quote);
  const found = new Set(findDigits(text).flatMap((number) => number.readings));
  for (const [words] of text.matchAll(new RegExp(`\\b${NUMBER_WORDS}\\b`, 'g'))) {
    found.add(String(valueOf(words)));
  }
  for (const [, digits = ''] of text.matchAll(/(?<![\d.,])(\d{1,3}(?: \d{3})+)(?!\d)/g)) {
    found.add(digits.replaceAll(' ', ''));
  }
  ORDINALS.forEach((word, i) => {
    if (new RegExp(`\\b${word}\\b`).test(text)) found.add(String(i + 1));
  });
  MONTHS.forEach((word, i) => {
    if (new RegExp(`\\b${word}\\b`).test(text)) found.add(String(i + 1));
  });
  // "A month" is one month.
  if (new RegExp(`\\b(?:an?|per|each|every) ${UNIT}(?!\\p{L})`, 'u').test(text)) found.add('1');
  // Times are written with 12 or with 24 hours.
  for (const [, digits = '', half] of text.matchAll(/\b(\d{1,2})(?::\d{2})? ?([ap])\.?m\b/g)) {
    const hour = Number(digits) % 12;
    found.add(String(half === 'p' ? hour + 12 : hour));
  }
  for (const [, digits = ''] of text.matchAll(/\b(\d{1,2}):\d{2}\b/g)) {
    const hour = Number(digits) % 12;
    found.add(String(hour === 0 ? 12 : hour));
  }
  return found;
}

/** Units such as km2 and names such as CO2, where the digit doesn't count anything. */
const UNIT_DIGITS = /\b(?:([kcm]?m)[23]|(co)2)\b/g;

/** The numbers a sentence states. Words count when they measure something, as in "two months". */
function numbersClaimed(sentence: string): NumberFound[] {
  const text = withoutFullHours(tidy(sentence).replace(UNIT_DIGITS, '$1$2')).replace(
    /(?<![\d.,])\d{1,3}(?: \d{3})+(?!\d)/g,
    (digits) => digits.replaceAll(' ', ''),
  );
  const words = [...text.matchAll(new RegExp(`\\b(${NUMBER_WORDS})[ -]${UNIT}(?!\\p{L})`, 'gu'))];
  const months = [
    ...text.matchAll(
      new RegExp(
        `\\b(${MONTHS.join('|')})(?:,? \\d)|\\d(?:st|nd|rd|th)?\\.? (?:of )?(${MONTHS.join('|')})\\b`,
        'g',
      ),
    ),
  ];
  return [
    ...findDigits(text),
    ...words.map(([, number = '']) => ({ readings: [String(valueOf(number))] })),
    ...months.map(([, before, after]) => ({
      readings: [String(MONTHS.indexOf(before ?? after ?? '') + 1)],
    })),
  ];
}

/**
 * Whether every number in a sentence is also in one of its quotes. How a number is written may
 * differ, as in "$1,250" and "1250 dollars" or "90 days" and "ninety days", but not its value.
 */
export function numbersAreQuoted(sentence: string, quotes: string[]): boolean {
  const quoted = new Set(quotes.flatMap((quote) => [...numbersIn(quote)]));
  return numbersClaimed(sentence).every(({ readings }) =>
    readings.some((value) => quoted.has(value)),
  );
}

export interface QuotedRows {
  headers: string[];
  /** Every row that the passage shows below them. */
  rows: string[][];
  /** The whole rows that the quote touches. */
  quoted: string[][];
  /** Whether the quote is from these rows only. */
  isAll: boolean;
}

export function quotedRows(quote: string, passage: string): QuotedRows | undefined {
  const lines = passage.split('\n');
  const separator = lines.findIndex(isTableSeparator);
  const parts = quote.split(' … ');
  const start = passage.indexOf(parts[0] ?? '');
  if (separator < 1 || start === -1) return undefined;
  const end = passage.indexOf(parts.at(-1) ?? '', start) + (parts.at(-1)?.length ?? 0);

  const found: QuotedRows = {
    headers: tableCells(lines[separator - 1] ?? ''),
    rows: [],
    quoted: [],
    isAll: true,
  };
  let offset = 0;
  lines.forEach((line, i) => {
    const isQuoted = offset < end && offset + line.length > start;
    offset += line.length + 1;
    if (i > separator && isTableRow(line)) {
      const cells = tableCells(line);
      found.rows.push(cells);
      if (isQuoted) found.quoted.push(cells);
    } else if (isQuoted) {
      found.isAll = false;
    }
  });
  return found;
}

const YEAR = /\b(?:19|20)\d\d\b/g;
const yearsIn = (text: string | null | undefined): string[] => text?.match(YEAR) ?? [];

/** Headers of columns that say when the values of a row are from. */
const DATES_ROWS =
  /(?<!\p{L})(?:years?|fy|fiscal|dates?|days?|weeks?|months?|quarters?|periods?|seasons?|as (?:of|at)|datum|monat|zeitraum|fecha|año|année|anno|ano)(?!\p{L})|jahr/iu;

/**
 * Whether a quoted row has a year that its values may be from. A year in another kind of column,
 * such as "In service since", describes something else. In case of doubt, it is taken for one.
 */
function hasOwnYear({ headers, rows, quoted }: QuotedRows, yearOfTable: string): boolean {
  return quoted.some((cells) =>
    cells.some((cell, column) => {
      if (yearsIn(cell).length === 0) return false;
      const header = headers[column] ?? '';
      return (
        column === 0 ||
        header === '' ||
        DATES_ROWS.test(header) ||
        // The rows seem to be from different years, and this one isn't from the table's.
        rows.some((row) => yearsIn(row[column]).includes(yearOfTable))
      );
    }),
  );
}

/**
 * The year that a passage is about according to its headings or its caption, as in "Wages by
 * sector, 2024". It only counts if there is just one, and if the evidence, which is a quote and
 * the headers of its columns, has none of its own. That one would be more exact.
 */
export function yearAbove(section: string | null, evidence: string[], passage: string): string[] {
  const years = [...new Set(yearsIn(section))];
  const [year] = years;
  if (year === undefined || years.length > 1) return [];

  const [quote = '', ...headers] = evidence;
  if (headers.some((header) => yearsIn(header).length > 0)) return [];
  const table = quotedRows(quote, passage);
  const hasOwn =
    table?.isAll && table.quoted.length > 0 ? hasOwnYear(table, year) : yearsIn(quote).length > 0;
  return hasOwn ? [] : [year];
}

/**
 * For a quote from a table, the headers of the columns that the sentence takes its values from.
 * A row alone doesn't say that a value is from 2023. A header only counts together with a value
 * below it, so that a value can't be passed off as one from another column.
 */
export function quotedHeaders(sentence: string, quote: string, passage: string): string[] {
  const table = quotedRows(quote, passage);
  if (!table) return [];
  const claimed = new Set(numbersClaimed(sentence).flatMap(({ readings }) => readings));
  return table.quoted.flatMap((cells) =>
    cells.flatMap((cell, column) => {
      const header = table.headers[column];
      return header && [...numbersIn(cell)].some((value) => claimed.has(value)) ? [header] : [];
    }),
  );
}
