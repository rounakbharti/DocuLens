import { describe, expect, it } from 'vitest';
import { numbersAreQuoted, quotedHeaders, yearAbove } from '../../src/rag/numbers.js';

describe('numbersAreQuoted', () => {
  it.each([
    ['The rent is $1,250.', 'The monthly rent is 1250 dollars'],
    ['The rent is 1250 dollars.', 'rent: $1,250.00'],
    ['Die Miete beträgt 1.250 Euro.', 'The rent is 1,250 euros'],
    ['The rent is 1 250 euros.', 'The rent is 1\u00a0250 euros'],
    ['Interest is 3.5%.', 'interest of 3.50 percent'],
    ['The fee is $35 per key.', 'Lost key | Per key | $35 | On request'],
    ['Give 90 days of notice.', 'ninety days of written notice'],
    ['Give ninety days of notice.', 'a notice period of 90 days'],
    ['It costs 250 dollars.', 'two hundred and fifty dollars'],
    ['There are 21 days of leave.', 'twenty-one days of leave'],
    ['It is due on the 1st.', 'due on the first working day'],
    ['It takes one month.', 'after a month'],
    ['It ends on 1 March 2025.', 'ends 2025-03-01'],
    ['It ends on 01.03.2025.', 'ends on March 1, 2025'],
    ['Quiet hours start at 10 PM.', 'from 22:00 until 07:00'],
    ['Quiet hours start at 22:00.', 'from 10 pm'],
    ['The two sides must agree.', 'both parties have to agree'],
    ['The landlord may refuse.', 'the landlord may refuse'],
  ])('accepts %j for %j', (sentence, quote) => {
    expect(numbersAreQuoted(sentence, [quote])).toBe(true);
  });

  it.each([
    ['The rent is 1,500 dollars.', 'The monthly rent is 1,250 dollars'],
    ['The rent is 250 dollars.', 'The monthly rent is 1,250 dollars'],
    ['The rent is 12.50 dollars.', 'The monthly rent is 1,250 dollars'],
    ['Interest is 35%.', 'interest of 3.5 percent'],
    ['The deposit is three months of rent.', 'The deposit equals two months of rent'],
    ['The deposit is 3 months of rent.', 'The deposit equals two months of rent'],
    ['It ends on 1 April 2025.', 'ends 2025-03-01'],
    ['It ends in 2026.', 'ends 2025-03-01'],
    ['Two months of rent, or $2,500, are due.', 'two months of rent'],
    ['The rent is 1,250 dollars.', 'The monthly rent is payable by bank transfer'],
  ])('rejects %j for %j', (sentence, quote) => {
    expect(numbersAreQuoted(sentence, [quote])).toBe(false);
  });

  it('looks in all of the quotes', () => {
    const sentence = 'The key is $35 and parking $120.';
    expect(numbersAreQuoted(sentence, ['Lost key $35', 'Parking $120'])).toBe(true);
    expect(numbersAreQuoted(sentence, ['Lost key $35'])).toBe(false);
    expect(numbersAreQuoted(sentence, [])).toBe(false);
  });
});

describe('quotedHeaders', () => {
  const passage = `| Region | 2023 Total | 2024 Total | Area in km2 |
| --- | --- | --- | --- |
| North | 1,204 | 980 | 31 |
| South | 77 | 1,204 | 12 |`;
  const accepts = (sentence: string, quote: string) =>
    numbersAreQuoted(sentence, [quote, ...quotedHeaders(sentence, quote, passage)]);
  const north = 'North | 1,204 | 980 | 31';

  it('lets a sentence name the column of a value', () => {
    expect(accepts('The 2023 total for the North was 1,204.', north)).toBe(true);
    expect(accepts('It was 1,204 in 2023 and 980 in 2024.', north)).toBe(true);
    expect(accepts('The area of the North is 31 km2.', north)).toBe(true);
    expect(accepts('In 2024 the South had 1,204.', 'South | 77 | 1,204')).toBe(true);
  });

  it('rejects a value from another column or row', () => {
    expect(accepts('The 2024 total for the North was 1,204.', north)).toBe(false);
    expect(accepts('The 2023 total for the North was 77.', north)).toBe(false);
    expect(accepts('The figures are from 2023.', north)).toBe(false);
  });

  it('finds nothing in plain text', () => {
    expect(quotedHeaders('In 2023 it was 5.', 'it was 5', 'In the end it was 5')).toEqual([]);
  });
});

describe('yearAbove', () => {
  const caption = 'Towns > Table 3: Unemployment by town, 2024';

  it('knows the year from the caption of a table', () => {
    expect(yearAbove(caption, ['Saltmarsh | 9.7%'], '')).toEqual(['2024']);
  });

  it('leaves it to the quote or the column when they name a year', () => {
    expect(yearAbove(caption, ['Saltmarsh | 9.7%', '2023 Total'], '')).toEqual([]);
    expect(yearAbove(caption, ['In 2023 it was 9.7%'], '')).toEqual([]);
  });

  describe('for a row with a year in another column', () => {
    const stations = `| Station | District | In service since | Downtime (hours) |
| --- | --- | --- | --- |
| Mallow Bridge | North | 1965 | 24 |
| Marten Beck | West | 1978 | 61 |`;
    const quote = 'Mallow Bridge | North | 1965 | 24';
    const proves = (sentence: string, section: string | null, row: string, passage: string) => {
      const evidence = [row, ...quotedHeaders(sentence, row, passage)];
      return numbersAreQuoted(sentence, [...evidence, ...yearAbove(section, evidence, passage)]);
    };
    const claim = 'Mallow Bridge had 24 hours of downtime in 2025.';

    it('takes the year of the values from the caption', () => {
      expect(proves(claim, 'Table 4. Pumping stations in 2025', quote, stations)).toBe(true);
    });

    it('rejects a year that only the question named', () => {
      expect(proves(claim, 'Pumping stations', quote, stations)).toBe(false);
      expect(proves(claim, null, quote, stations)).toBe(false);
      expect(proves(claim, 'Table 4. Pumping stations in 2023', quote, stations)).toBe(false);
    });

    it('trusts a column that dates the row over the caption', () => {
      const caption = 'Table 1. Unemployment up to 2025';
      const sentence = 'The rate in Saltmarsh was 9.7% in 2025.';
      for (const header of ['Year', 'Reporting period', 'Survey date', 'Jahr', '']) {
        const passage = `| Town | ${header} | Rate |\n| --- | --- | --- |\n| Saltmarsh | 2023 | 9.7% |`;
        expect(proves(sentence, caption, 'Saltmarsh | 2023 | 9.7%', passage), header).toBe(false);
      }
      const byYear = '| Results | Rate |\n| --- | --- |\n| 2023 | 9.7% |\n| 2024 | 9.1% |';
      expect(proves('The rate was 9.7% in 2025.', caption, '2023 | 9.7%', byYear)).toBe(false);
    });

    it('trusts a column that has the year of the caption among others', () => {
      const passage =
        '| Town | Survey | Rate |\n| --- | --- | --- |\n| Saltmarsh | 2023 | 9.7% |\n| Saltmarsh | 2025 | 8.2% |';
      const sentence = 'The rate in Saltmarsh was 9.7% in 2025.';
      expect(proves(sentence, 'Rates in 2025', 'Saltmarsh | 2023 | 9.7%', passage)).toBe(false);
    });
  });

  it('does not choose between several years', () => {
    expect(yearAbove('Wages, 2023 and 2024', ['Retail | 2,210'], '')).toEqual([]);
    expect(yearAbove(null, ['Retail | 2,210'], '')).toEqual([]);
  });
});
