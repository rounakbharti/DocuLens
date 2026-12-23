import { describe, expect, it } from 'vitest';
import { numbersAreQuoted } from '../../src/rag/numbers.js';
import { withoutNumbersInRange } from '../../src/rag/ranges.js';

/** Whether the numbers of a sentence are proven, with a quote from a table or from plain text. */
const isProven = (question: string, sentence: string, quotes: string[], passage: string | null) =>
  numbersAreQuoted(
    withoutNumbersInRange(
      sentence,
      question,
      quotes.map((quote) => ({ quote, passage })),
    ),
    quotes,
  );

const holidays = `| Years of service | Paid holidays | Birthday off |
| --- | --- | --- |
| Less than 2 | 26 days | No |
| 2 to 5 | 28 days | Yes |
| More than 5 | 31 days | Yes |`;
const LESS = 'Less than 2 | 26 days | No';
const BETWEEN = '2 to 5 | 28 days | Yes';
const MORE = 'More than 5 | 31 days | Yes';

describe('a number from the question in a row with a range', () => {
  const question = 'How many paid holidays does an employee get after 3 years?';
  const claim = (days: number) =>
    `An employee gets ${days} paid holidays after 3 years of service.`;

  it('is proven by the row it belongs to', () => {
    expect(isProven(question, claim(28), [BETWEEN], holidays)).toBe(true);
    const inWords = 'After three years, an employee gets 28 paid holidays.';
    expect(isProven(question, inWords, [BETWEEN], holidays)).toBe(true);
    expect(isProven('And after 1 year?', 'After 1 year, it is 26 days.', [LESS], holidays)).toBe(
      true,
    );
    expect(
      isProven('And after 12 years?', 'After 12 years, it is 31 days.', [MORE], holidays),
    ).toBe(true);
  });

  it('is not proven by any other row', () => {
    expect(isProven(question, claim(31), [MORE], holidays)).toBe(false);
    expect(isProven(question, claim(26), [LESS], holidays)).toBe(false);
    // The right row next to the wrong one doesn't make up for it.
    expect(isProven(question, claim(31), [BETWEEN, MORE], holidays)).toBe(false);
  });

  it('does not prove the value that the answer adds', () => {
    expect(isProven(question, claim(29), [BETWEEN], holidays)).toBe(false);
    expect(isProven(question, 'After 3 years, it is 3 days.', [BETWEEN], holidays)).toBe(false);
  });

  it('has to count the same thing', () => {
    for (const unit of ['children', 'months', 'euros', 'times']) {
      const asked = `How many paid holidays does an employee with 3 ${unit} get?`;
      const answer = `An employee with 3 ${unit} gets 28 paid holidays.`;
      expect(isProven(asked, answer, [BETWEEN], holidays), unit).toBe(false);
    }
  });

  it('has to be in the question', () => {
    const asked = 'How many paid holidays does an employee get?';
    expect(isProven(asked, claim(28), [BETWEEN], holidays)).toBe(false);
  });

  it('is only proven by what is quoted', () => {
    expect(isProven(question, claim(28), ['28 days'], holidays)).toBe(false);
  });
});

describe('a number from the question in plain text with a range', () => {
  it.each([
    [
      'up to 90 euros',
      'Repairs of up to 90 euros are paid by the tenant.',
      '60 euros',
      '120 euros',
    ],
    ['a currency sign', 'Claims of up to $1,250 need no approval.', '$900', '$1,300'],
    ['at least', 'Groups of at least 10 people pay half.', '12 people', '9 people'],
    ['no more than', 'Bags of no more than 20 kg are free.', '15 kg', '25 kg'],
    ['not less than', 'It holds loads of not less than 20 kg.', '25 kg', '15 kg'],
    ['under', 'Parcels under 2 kg fit in the box.', '1.5 kg', '2.5 kg'],
    ['between', 'A stay of between 3 and 6 nights costs less.', '4 nights', '8 nights'],
    ['words', 'Trips of two to five working days need a form.', '3 working days', '6 working days'],
    ['a dash', 'Children of 5–15 years pay half.', '7 years', '16 years'],
    ['or more', 'With 10 years or more, you get a bonus.', '12 years', '9 years'],
    ['percent', 'A share of more than 25% must be reported.', '30 percent', '20 percent'],
  ])('%s', (_, quote, inside, outside) => {
    const answer = (count: string) => `Yes, that applies to ${count}.`;
    expect(isProven(`Does it apply to ${inside}?`, answer(inside), [quote], quote)).toBe(true);
    expect(isProven(`Does it apply to ${outside}?`, answer(outside), [quote], quote)).toBe(false);
  });

  it.each([
    ['two units', 'It takes 2 months to 5 years.', '3 years'],
    ['a time of day', 'Open from 10:00 to 15:00 hours.', '12 hours'],
    ['dates', 'The offer runs from 1.3.2026 to 5.3.2026.', '4 days'],
    ['a range without a unit', 'See sections 2 to 5.', '3 years'],
    ['a number that can be read in two ways', 'Loads of up to 1.250 kg are fine.', '900 kg'],
  ])('is not proven by %s', (_, quote, count) => {
    expect(isProven(`What about ${count}?`, `That is fine for ${count}.`, [quote], quote)).toBe(
      false,
    );
  });
});

describe('the unit in the header of a column', () => {
  const proves = (header: string, count: string) => {
    const passage = `| ${header} | Fare |\n| --- | --- |\n| 5 to 15 | $4 |`;
    return isProven(
      `What do ${count} cost?`,
      `For ${count}, the fare is $4.`,
      ['5 to 15 | $4'],
      passage,
    );
  };

  it('can be anywhere in it', () => {
    expect(proves('Length (metres)', '7 metres')).toBe(true);
    expect(proves('Age', '7 years')).toBe(true);
    expect(proves('Working days', '7 working days')).toBe(true);
  });

  it('is not what the values are per', () => {
    expect(proves('Price per year', '7 years')).toBe(false);
  });
});
