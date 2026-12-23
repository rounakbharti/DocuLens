import type { Golden } from './golden.js';

export interface CitedPlace {
  document: string | null;
  page: number | null;
  versionNo: number | null;
}

/** What the pipeline did with a question. */
export interface Outcome {
  status: string;
  answer: string;
  citations: CitedPlace[];
  /** The passages that were given to the model, or that would have been. */
  retrieved: { document: string; pageStart: number | null; pageEnd: number | null }[];
  relevance?: number | undefined;
  latencyMs: number;
  requests: { gemini: number; voyage: number };
}

export interface Grade {
  correct: boolean;
  reason: string;
}

export interface Result extends Outcome {
  id: string;
  category: Golden['category'];
  question: string;
  expect: Golden['expect'];
  /** What a model said about an answer in free text. */
  grade?: Grade;
  /** Whether it answered or abstained as it should. */
  behaved: boolean;
  /** It behaved, everything expected is in the answer and nothing forbidden. */
  correct: boolean;
  /** It gave an answer, but with a wrong fact or without one that matters. Worse than abstaining. */
  wrong: boolean;
  /** Every expected document and page is cited. Only for answers that are expected. */
  cited?: boolean;
  /** Every expected document and page was among the passages. */
  found?: boolean;
  /** Something from an older version was in the answer or its citations. */
  outdated: boolean;
  problems: string[];
}

/** Evens out how numbers, dashes and spaces are written. */
const normalise = (text: string) =>
  text
    .toLowerCase()
    .replace(/(?<=\d),(?=\d{3})/g, '')
    .replace(/[‐‑‒–—]/g, '-')
    .replace(/[’‘]/g, "'")
    .replace(/\s+/g, ' ');

/** Whether a text contains a phrase that is not just a part of a longer word or number. */
export function contains(text: string, phrase: string): boolean {
  const escaped = normalise(phrase).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\p{L}\\d]|\\d[.:])${escaped}(?![\\p{L}\\d]|[.:]\\d)`, 'u').test(
    normalise(text),
  );
}

const writings = (fact: string | string[]) => (typeof fact === 'string' ? [fact] : fact);

export function score(
  golden: Golden,
  outcome: Outcome,
  activeVersions: Map<string, number>,
  grade?: Grade,
): Result {
  const { status, citations, retrieved } = outcome;
  // The numbers of the citations are not part of what the answer says.
  const text = outcome.answer.replace(/ ?\[\d+\]/g, '');
  const answered = status === 'answered';
  const behaved = answered === (golden.expect === 'answer') && status !== 'error';
  const problems: string[] = [];
  if (!behaved) problems.push(answered ? 'answered instead of abstaining' : `status: ${status}`);

  const missing = golden.facts.filter((fact) => !writings(fact).some((way) => contains(text, way)));
  if (answered) for (const fact of missing) problems.push(`missing: ${writings(fact)[0]}`);
  const hidesGap = golden.gap && answered && !/documents don[’']t say/i.test(text);
  if (hidesGap) problems.push('does not say what is missing');
  const forbidden = golden.forbidden.filter((phrase) => contains(text, phrase));
  for (const phrase of forbidden) problems.push(`must not say: ${phrase}`);
  if (grade && !grade.correct) problems.push(`graded as wrong: ${grade.reason}`);

  const oldVersion = citations.some(
    ({ document, versionNo }) =>
      document !== null && versionNo !== (activeVersions.get(document) ?? versionNo),
  );
  if (oldVersion) problems.push('cites an old version');

  const { sources } = golden;
  const cited = sources.every(({ document, page }) =>
    citations.some((c) => c.document === document && (page === undefined || c.page === page)),
  );
  if (answered && !cited) problems.push('does not cite the expected source');
  const found = sources.every(({ document, page }) =>
    retrieved.some(
      (passage) =>
        passage.document === document &&
        (page === undefined ||
          ((passage.pageStart ?? page) <= page && page <= (passage.pageEnd ?? page))),
    ),
  );
  if (!found) problems.push('expected passage not retrieved');

  const correct =
    behaved &&
    missing.length === 0 &&
    forbidden.length === 0 &&
    !hidesGap &&
    grade?.correct !== false;
  return {
    id: golden.id,
    category: golden.category,
    question: golden.question,
    expect: golden.expect,
    ...outcome,
    ...(grade && { grade }),
    behaved,
    correct,
    wrong: golden.expect === 'answer' && answered && !correct,
    ...(golden.expect === 'answer' && { cited: answered && cited, found }),
    outdated: oldVersion || (golden.category === 'versioning' && forbidden.length > 0),
    problems,
  };
}

/** Passed on every count. */
export const passed = (result: Result) =>
  result.correct && result.cited !== false && !result.outdated;

const share = (part: number, whole: number) => (whole === 0 ? null : part / whole);

function percentile(values: number[], p: number): number | null {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)] ?? null;
}

export function summarise(results: Result[]) {
  const answerable = results.filter(({ expect }) => expect === 'answer');
  const unanswerable = results.filter(({ expect }) => expect === 'abstain');
  const answered = answerable.filter(({ status }) => status === 'answered');
  const abstained = results.filter(({ status }) => status === 'abstained');
  const rightlyAbstained = abstained.filter(({ expect }) => expect === 'abstain');
  const sum = (service: 'gemini' | 'voyage') =>
    results.reduce((total, { requests }) => total + requests[service], 0);

  const categories = [...new Set(results.map(({ category }) => category))];
  return {
    questions: results.length,
    passed: share(results.filter(passed).length, results.length),
    /** Of the questions with an answer, how many were answered with the right facts. */
    correct: share(answerable.filter(({ correct }) => correct).length, answerable.length),
    /** Of the answers given to them, how many cite every expected document and page. */
    citations: share(answered.filter(({ cited }) => cited).length, answered.length),
    /** Of the questions with an answer, for how many the search found the passages. */
    retrieval: share(answerable.filter(({ found }) => found).length, answerable.length),
    abstainPrecision: share(rightlyAbstained.length, abstained.length),
    abstainRecall: share(rightlyAbstained.length, unanswerable.length),
    /** Of the questions without an answer, how many got one anyway. */
    hallucinations: share(
      unanswerable.filter(({ status }) => status === 'answered').length,
      unanswerable.length,
    ),
    /** Answers to questions with an answer, but not the right one. */
    wrong: results.filter(({ wrong }) => wrong).length,
    outdated: results.filter(({ outdated }) => outdated).length,
    latencyMs: {
      p50: percentile(
        results.map(({ latencyMs }) => latencyMs),
        0.5,
      ),
      p95: percentile(
        results.map(({ latencyMs }) => latencyMs),
        0.95,
      ),
    },
    requests: { gemini: sum('gemini'), voyage: sum('voyage') },
    byCategory: categories.map((category) => {
      const own = results.filter((result) => result.category === category);
      return { category, passed: own.filter(passed).length, questions: own.length };
    }),
  };
}

export type Summary = ReturnType<typeof summarise>;
