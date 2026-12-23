import { passed, type Result, type Summary } from './score.js';

export type Settings = Record<string, string | number>;

const percent = (value: number | null) =>
  value === null ? '–' : `${Math.round(value * 1000) / 10}%`;
const seconds = (ms: number | null) => (ms === null ? '–' : `${(ms / 1000).toFixed(1)} s`);
const cell = (text: string) => text.replace(/\s+/g, ' ').replace(/\|/g, '\\|');

const table = (head: string[], rows: string[][]) =>
  [head, head.map(() => '---'), ...rows]
    .map((row) => `| ${row.map(cell).join(' | ')} |`)
    .join('\n');

export function report(summary: Summary, results: Result[], settings: Settings): string {
  const failed = results.filter((result) => !passed(result));
  return `# Evaluation results

${table(
  ['Measure', 'Result'],
  [
    ['Questions passed on every count', percent(summary.passed)],
    ['Correct answers', percent(summary.correct)],
    ['Answers that cite the expected page', percent(summary.citations)],
    ['Expected passages found by the search', percent(summary.retrieval)],
    ['Abstained rightly, of all times it abstained', percent(summary.abstainPrecision)],
    ['Abstained, of all times it should have', percent(summary.abstainRecall)],
    ['Made-up answers to unanswerable questions', percent(summary.hallucinations)],
    ['Answers with a wrong or missing fact', String(summary.wrong)],
    ['Answers with something from an old version', String(summary.outdated)],
    ['Time to the full answer, median', seconds(summary.latencyMs.p50)],
    ['Time to the full answer, 95th percentile', seconds(summary.latencyMs.p95)],
    ['Requests to Gemini', String(summary.requests.gemini)],
    ['Requests to Voyage', String(summary.requests.voyage)],
  ],
)}

## By category

${table(
  ['Category', 'Passed'],
  summary.byCategory.map((row) => [row.category, `${row.passed} of ${row.questions}`]),
)}

## Failed questions

${
  failed.length === 0
    ? 'None.'
    : table(
        ['Question', 'Problem', 'Answer'],
        failed.map(({ id, question, problems, answer }) => [
          `${question} (${id})`,
          problems.join('; '),
          answer,
        ]),
      )
}

## Settings

${table(
  ['Setting', 'Value'],
  Object.entries(settings).map(([name, value]) => [name, String(value)]),
)}
`;
}
