import { describe, expect, it } from 'vitest';
import { fixtures, readFixture } from '../../eval/corpus.js';
import { loadGolden, type Golden } from '../../eval/golden.js';
import { report } from '../../eval/report.js';
import { contains, score, summarise, type Outcome } from '../../eval/score.js';
import { inspectFile } from '../../src/documents/inspect-file.js';
import { extractText } from '../../src/ingestion/extract/index.js';

const golden = await loadGolden();

describe('the questions', () => {
  it('have ids of their own', () => {
    expect(new Set(golden.map(({ id }) => id)).size).toBe(golden.length);
  });

  it('expect facts that are on the page they name', async () => {
    const pages = new Map<string, Map<number | null, string>>();
    // The last upload of a document counts, as in the app.
    for (const fixture of fixtures) {
      const data = await readFixture(fixture);
      const { mime } = await inspectFile(fixture.name, data, 100);
      const extracted = await extractText(mime, data, new AbortController().signal);
      const title = fixture.name.replace(/\.[^.]+$/, '');
      pages.set(title, new Map(extracted.map(({ page, text }) => [page, text])));
    }
    for (const { id, facts, forbidden, sources } of golden) {
      // The scan has no text without a model that reads it.
      if (sources.some(({ document }) => document === 'Bus Fares')) continue;
      const text = sources
        .map(({ document, page }) => pages.get(document)?.get(page ?? null) ?? '')
        .join('\n');
      for (const fact of facts) {
        const writings = typeof fact === 'string' ? [fact] : fact;
        expect(
          writings.some((writing) => contains(text, writing)),
          `${id}: ${writings.join(' or ')}`,
        ).toBe(true);
      }
      // Otherwise a right answer could be marked as wrong.
      for (const phrase of forbidden) {
        if (sources.length > 0 && phrase !== 'free of charge' && phrase !== 'out of business') {
          expect(contains(text, phrase) && id, phrase).not.toBe(id);
        }
      }
    }
  });
});

const question = (overrides: Partial<Golden> = {}): Golden => ({
  id: 'rent',
  category: 'versioning',
  user: 'owner',
  before: [],
  question: 'What is the rent?',
  expect: 'answer',
  facts: ['1,385'],
  gap: false,
  forbidden: ['1,250'],
  sources: [{ document: 'Lease', page: 1 }],
  ...overrides,
});

const outcome = (overrides: Partial<Outcome> = {}): Outcome => ({
  status: 'answered',
  answer: 'The rent is $1,385. [1]',
  citations: [{ document: 'Lease', page: 1, versionNo: 2 }],
  retrieved: [{ document: 'Lease', pageStart: 1, pageEnd: 2 }],
  latencyMs: 1000,
  requests: { gemini: 1, voyage: 2 },
  ...overrides,
});

const active = new Map([['Lease', 2]]);
const unanswerable = question({ expect: 'abstain', facts: [], sources: [], category: 'fact' });

describe('scoring', () => {
  it('finds whole numbers and words only', () => {
    expect(contains('The rent is $1,385.', '1385')).toBe(true);
    expect(contains('The rent is $11,385.', '1,385')).toBe(false);
    expect(contains('It is 9.75 percent', '9.7')).toBe(false);
    expect(contains('From 22:00 to 7:00', '22')).toBe(false);
    expect(contains('Within 30\u00a0days', '30 days')).toBe(true);
  });

  it('passes an answer with the right facts and source', () => {
    expect(score(question(), outcome(), active)).toMatchObject({
      correct: true,
      cited: true,
      found: true,
      outdated: false,
      problems: [],
    });
  });

  it('does not take the number of a citation for a fact', () => {
    const result = score(question({ facts: ['1'] }), outcome({ answer: 'Some. [1]' }), active);
    expect(result.correct).toBe(false);
  });

  it.each<[string, Partial<Outcome>, object]>([
    ['a wrong value', { answer: 'It is $1,400.' }, { correct: false, wrong: true }],
    ['a value of an old version', { answer: '$1,385, not $1,250' }, { outdated: true }],
    [
      'the wrong page',
      { citations: [{ document: 'Lease', page: 2, versionNo: 2 }] },
      { cited: false },
    ],
    [
      'an old version',
      { citations: [{ document: 'Lease', page: 1, versionNo: 1 }] },
      { outdated: true },
    ],
    ['a missed passage', { retrieved: [] }, { found: false }],
    [
      'no answer',
      { status: 'abstained' },
      { behaved: false, correct: false, wrong: false, cited: false },
    ],
  ])('notices %s', (_name, changes, expected) => {
    expect(score(question(), outcome(changes), active)).toMatchObject(expected);
  });

  it('expects an answer to say what the documents leave open', () => {
    const partial = question({ gap: true });
    expect(score(partial, outcome(), active).correct).toBe(false);
    const answer = 'The rent is $1,385. [1] The documents don’t say who pays for water.';
    expect(score(partial, outcome({ answer }), active).correct).toBe(true);
  });

  it('counts how often it abstained and made something up', () => {
    const abstained = { status: 'abstained', answer: 'Not found.', citations: [] };
    const summary = summarise([
      score(question(), outcome(), active),
      score(question(), outcome(abstained), active),
      score(unanswerable, outcome(abstained), active),
      score(unanswerable, outcome({ latencyMs: 9000 }), active),
    ]);
    expect(summary).toMatchObject({
      passed: 0.5,
      correct: 0.5,
      citations: 1,
      abstainPrecision: 0.5,
      abstainRecall: 0.5,
      hallucinations: 0.5,
      latencyMs: { p50: 1000, p95: 9000 },
      requests: { gemini: 4, voyage: 8 },
    });
  });

  it('lists the failures in the report', () => {
    const results = [score(question(), outcome({ answer: 'It is | $1,400.' }), active)];
    const text = report(summarise(results), results, { Model: 'test' });
    expect(text).toContain('| Correct answers | 0% |');
    expect(text).toContain('| Answers with a wrong or missing fact | 1 |');
    expect(text).toContain('| What is the rent? (rent) | missing: 1,385 | It is \\| $1,400. |');
  });
});
