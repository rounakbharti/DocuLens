import { NUMBER, quotedRows, tidy, valueOfNumber } from './numbers.js';

// A row such as "2 to 5 years: 28 days" answers a question about 3 years, although it doesn't
// say 3. So a number from the question also counts as proven if the quotes give a range that it is
// in. What the answer adds to it, here the 28 days, still has to be in a quote.

/** Words that can follow a number without being what it counts. */
const NOT_A_UNIT = new Set(
  'a after an and are as at before but by can do does for from had has have if in into is it no not of on or per than that the then this to until was were when which will with'.split(
    ' ',
  ),
);
const CURRENCIES: Record<string, string> = { $: 'dollar', '€': 'euro', '£': 'pound', '₹': 'rupee' };
const UNIT = String.raw`(?:(?:full|whole|working|business|calendar) )?\p{L}+`;

/** A number and what it counts, if that comes next. Leaves out parts of times and dates. */
const COUNT = String.raw`(?<![\p{L}\d.,:/-])(${NUMBER})(?![\d:/]|[.,]\d)(?:[ -](${UNIT}))?(?!\p{L})`;
const SECOND_COUNT = COUNT.replace(/^\(\?<!.*?\]\)/, '');

type Test = (value: number) => boolean;

interface Range {
  contains: Test;
  /** What is counted, such as "year". */
  units: string[];
}

const LIMITS: [string, (limit: number) => Test][] = [
  [
    '(?:no|not|never) (?:(?:more|longer|larger|higher|greater) than|over|above)',
    (limit) => (value) => value <= limit,
  ],
  [
    '(?:no|not|never) (?:(?:less|fewer|shorter|smaller|lower) than|under|below)',
    (limit) => (value) => value >= limit,
  ],
  ['(?:up to|at most|a maximum of|within)', (limit) => (value) => value <= limit],
  ['(?:at least|a minimum of)', (limit) => (value) => value >= limit],
  [
    '(?:(?:less|fewer|shorter|smaller|lower) than|under|below)',
    (limit) => (value) => value < limit,
  ],
  [
    '(?:(?:more|longer|larger|higher|greater) than|over|above)',
    (limit) => (value) => value > limit,
  ],
];

/** Writes units and amounts in one way, so that "$60" and "60 dollars" are the same. */
const normalise = (text: string) =>
  tidy(text)
    .replace(
      /([$€£₹]) ?(\d+(?:[.,]\d+)*)/g,
      (_, sign: string, amount: string) => `${amount} ${CURRENCIES[sign] ?? ''}`,
    )
    .replace(/ ?(?:%|\bper ?cent\b)/g, ' percent')
    .replace(/[–—]/g, '-');

const unitOf = (text: string | undefined): string | undefined =>
  text === undefined || NOT_A_UNIT.has(text) ? undefined : text.replace(/(?<=\p{L}{2})s$/u, '');

/** What the numbers of a column may count, as in "Years of service" and "Length (metres)". */
function unitsOfHeader(header: string): string[] {
  const text = normalise(header).replace(/\b(?:per|an?|each|every) \p{L}+/gu, ' ');
  const units = [...text.matchAll(new RegExp(UNIT, 'gu'))].flatMap(([word]) => unitOf(word) ?? []);
  return units.includes('age') ? [...units, 'year'] : units;
}

/** The ranges in a text, such as "2 to 5 years", "less than 2 years" and "10 years or more". */
function rangesIn(quote: string, columnUnits: string[] = []): Range[] {
  const ranges: Range[] = [];
  const add = (contains: Test, ...counted: (string | undefined)[]) => {
    const own = [...new Set(counted.flatMap((unit) => unitOf(unit) ?? []))];
    // The numbers of "2 months to 5 years" can't be compared with one that has a single unit.
    if (own.length <= 1) ranges.push({ contains, units: own.length > 0 ? own : columnUnits });
  };

  type Groups = (string | undefined)[];
  let text = normalise(quote);
  // A range is taken out once it is read, so that no part of it is read as another one.
  const read = (pattern: string, onMatch: (groups: Groups) => void) => {
    text = text.replace(new RegExp(pattern, 'gu'), (_, ...groups: Groups) => {
      onMatch(groups);
      return ' ; ';
    });
  };
  const readBetween = ([from, fromUnit, to, toUnit]: Groups) => {
    const [low, high] = [valueOfNumber(from), valueOfNumber(to)];
    if (low === undefined || high === undefined) return;
    add((value) => value >= low && value <= high, fromUnit, toUnit);
  };

  read(`\\bbetween ${COUNT} and ${SECOND_COUNT}`, readBetween);
  read(`${COUNT}(?: ?- ?| (?:up )?to )${SECOND_COUNT}`, readBetween);
  for (const [words, test] of LIMITS) {
    read(`\\b${words} ${COUNT}`, ([number, unit]) => {
      const limit = valueOfNumber(number);
      if (limit !== undefined) add(test(limit), unit);
    });
  }
  read(`${COUNT} (?:or|and) (?:more|over|above|longer|older)\\b`, ([number, unit]) => {
    const limit = valueOfNumber(number);
    if (limit !== undefined) add((value) => value >= limit, unit);
  });
  return ranges;
}

/** The ranges that a quote gives. In a row of a table, the header can say what they count. */
function rangesOf({ quote, passage }: Evidence): Range[] {
  if (quote === null) return [];
  const table = quotedRows(quote, passage ?? '');
  if (!table?.isAll || table.quoted.length === 0) return rangesIn(quote);
  const quoted = normalise(quote);
  return table.quoted.flatMap((cells) =>
    cells.flatMap((cell, column) =>
      cell !== '' && quoted.includes(normalise(cell).trim())
        ? rangesIn(cell, unitsOfHeader(table.headers[column] ?? ''))
        : [],
    ),
  );
}

interface Evidence {
  quote: string | null;
  passage: string | null;
}

/**
 * The sentence without the numbers that it repeats from the question and that are in a range of
 * its quotes. They have to count the same thing, and be in every range that does, so that the row
 * for "more than 5 years" proves nothing about 3 years.
 */
export function withoutNumbersInRange(
  sentence: string,
  question: string,
  evidence: Evidence[],
): string {
  const ranges = evidence.flatMap(rangesOf);
  const counts = (text: string) => normalise(text).matchAll(new RegExp(COUNT, 'gu'));
  const proven = new Set<string>();
  for (const [, number, counted] of counts(question)) {
    const value = valueOfNumber(number);
    const unit = unitOf(counted);
    if (value === undefined || unit === undefined) continue;
    const about = ranges.filter(({ units }) => units.includes(unit));
    if (about.length > 0 && about.every(({ contains }) => contains(value))) {
      proven.add(`${value} ${unit}`);
    }
  }
  if (proven.size === 0) return sentence;
  return normalise(sentence).replace(
    new RegExp(COUNT, 'gu'),
    (match, number: string, counted?: string) =>
      proven.has(`${valueOfNumber(number)} ${unitOf(counted)}`) ? ' ; ' : match,
  );
}
