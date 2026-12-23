import type { ChatEvent, Citation, Message } from '@doculens/shared';
import type { Llm } from '../ai/types.js';
import { searchQuery } from './follow-up.js';
import { numbersAreQuoted, quotedHeaders, yearAbove } from './numbers.js';
import { withoutNumbersInRange } from './ranges.js';
import {
  Answer,
  buildPrompt,
  isYesOrNo,
  sourceId,
  type AnswerSentence,
  type Turn,
} from './prompt.js';
import { readSentences } from './read-answer.js';
import { hasReadyDocuments, retrieve, type RetrieveDeps, type Source } from './retrieve.js';
import { pageAt, verifyQuote, widenQuote } from './verify.js';

export const NOT_FOUND = 'I couldn’t find this in your documents.';
export const NOTHING_TO_SEARCH =
  'There is nothing to search yet. Upload a document, or wait until one is ready, and ask again.';

const FIRST_WORDS_TIMEOUT_MS = 12_000;
/** How long to go on trying when the AI service is overloaded, before giving up. */
const BUSY_PATIENCE_MS = 30_000;
/** From this relevance on, a yes or no question is asked again when the model finds no answer. */
const SECOND_LOOK_RELEVANCE = 0.6;
const RELATED_PASSAGES = 3;
const EXCERPT_LENGTH = 200;
const MAX_GAPS = 2;

/**
 * The only kind of sentence that may go without a citation. It can't hold a second clause, or a
 * number that isn't in the question, so that nothing unproven gets in with it.
 */
const GAP =
  /^The documents don[’']t say (?!.*\b(but|however|although|though|because|so|since)\b)[^.!?,;:[\](){}<>*\n]{3,150}\.$/i;

export interface AnswerDeps extends RetrieveDeps {
  llm: Llm;
  /** Below this relevance, the model isn't asked because the documents don't hold an answer. */
  gateThreshold: number;
}

export interface Question {
  userId: string;
  text: string;
  documentIds?: string[] | undefined;
  /** Earlier turns, oldest first. */
  history: Turn[];
}

export interface AnswerCitation extends Citation {
  chunkId: string;
}

/** Filled in while the answer is being written, so that a part of it can be kept. */
export interface AnswerDraft {
  content: string;
  /** When there is no answer, the passages that came closest to one. */
  citations: AnswerCitation[];
  status: NonNullable<Message['status']>;
}

export const newDraft = (): AnswerDraft => ({ content: '', citations: [], status: 'interrupted' });

/** Citations as the client gets them. */
export const publicCitations = (citations: AnswerCitation[]): Citation[] =>
  citations.map(({ chunkId: _, ...rest }) => rest);

const toCitation = (
  source: Source,
  position: number,
  quote: string,
  page: number | null,
): AnswerCitation => ({
  position,
  chunkId: source.chunkId,
  documentId: source.documentId,
  documentTitle: source.documentTitle,
  versionId: source.versionId,
  versionNo: source.versionNo,
  page,
  quote,
  section: source.section,
  passage: source.text,
});

/** The start of a passage, without its headings. */
function excerpt(text: string): string {
  const body = text.replace(/^(?:#+ .*\s+)+(?=\S)/, '');
  if (body.length <= EXCERPT_LENGTH) return body;
  return body.slice(0, EXCERPT_LENGTH).replace(/\s+\S*$/, '');
}

/**
 * The citations of a sentence whose quotes are really there. A repeated quote keeps its number.
 * With `widen`, each quote becomes the whole sentence that it was taken from.
 */
function verifyCitations(
  sentence: AnswerSentence,
  sources: Source[],
  known: AnswerCitation[],
  widen = false,
): AnswerCitation[] {
  const verified: AnswerCitation[] = [];
  for (const { source: id, quote } of sentence.citations) {
    const source = sources.find((_, i) => sourceId(i) === id.trim());
    const exact = source && verifyQuote(quote, source.text);
    if (!exact) continue;
    const match = widen ? widenQuote(exact, source.text) : exact;

    const isSame = (citation: AnswerCitation) =>
      citation.chunkId === source.chunkId && citation.quote === match.text;
    if (verified.some(isSame)) continue;
    const isNew = verified.filter((citation) => !known.includes(citation)).length;
    verified.push(
      known.find(isSame) ??
        toCitation(
          source,
          known.length + isNew + 1,
          match.text,
          pageAt(source.pageOffsets ?? [], match.start) ?? source.pageStart,
        ),
    );
  }
  return verified;
}

/**
 * The text without references to sources, which the model sometimes adds although it is told not
 * to. Numbers in brackets are reserved for the citations. An id such as S1 can also be a name in a
 * document, so it only goes if the sentence cites that source and the source doesn't mention it.
 */
function withoutSourceIds({ text, citations }: AnswerSentence, sources: Source[]): string {
  let result = text.replace(/\s*\[\s*S?\d+(\s*,\s*S?\d+)*\s*\]/g, '');
  sources.forEach((source, i) => {
    const id = sourceId(i);
    const isCited = citations.some((citation) => citation.source.trim() === id);
    if (!isCited || new RegExp(`\\b${id}\\b`).test(source.text)) return;
    result = result.replace(new RegExp(`\\s*(?:\\(${id}\\)|\\b${id}\\b)`, 'g'), '');
  });
  return result.trim();
}

/** Whether the quotes, and what they are filed under, hold every number of a sentence. */
function isProven(text: string, question: string, cited: AnswerCitation[]): boolean {
  const evidence = cited.flatMap(({ quote, passage, section }) => {
    if (quote === null) return [];
    const context = passage ?? '';
    const quoted = [quote, ...quotedHeaders(text, quote, context)];
    return [...quoted, ...yearAbove(section, quoted, context)];
  });
  return (
    cited.length > 0 && numbersAreQuoted(withoutNumbersInRange(text, question, cited), evidence)
  );
}

const isListItem = (text: string) => text.startsWith('- ');

function separator(previous: string | undefined, next: string): string {
  if (previous === undefined) return '';
  if (isListItem(next)) return '\n';
  return isListItem(previous) ? '\n\n' : ' ';
}

/**
 * Answers a question from the user's documents. Each sentence is checked before it is sent: its
 * quotes must really be in the documents, and its numbers in the quotes. Other sentences are left
 * out, and if none is left, the answer is that the documents don't say.
 */
export async function answerQuestion(
  deps: AnswerDeps,
  { userId, text: question, documentIds, history }: Question,
  draft: AnswerDraft,
  emit: (event: ChatEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  const emitCitations = (citations: AnswerCitation[]) =>
    emit({ type: 'citations', citations: publicCitations(citations) });

  const abstain = (content: string, closest: Source[] = []) => {
    draft.content = content;
    draft.status = 'abstained';
    draft.citations = closest
      .slice(0, RELATED_PASSAGES)
      .map((source, i) => toCitation(source, i + 1, excerpt(source.text), source.pageStart));
    if (closest.length > 0) emitCitations(draft.citations);
    emit({ type: 'delta', text: content });
  };

  if (!(await deps.db.withUser(userId, (tx) => hasReadyDocuments(tx, documentIds)))) {
    abstain(NOTHING_TO_SEARCH);
    return;
  }

  emit({ type: 'status', step: 'searching' });
  const { query, isWrittenOut } = await searchQuery(deps, question, history, signal);
  const { sources, relevance } = await retrieve(deps, { userId, query, documentIds }, signal);
  if (sources.length === 0 || (relevance !== undefined && relevance < deps.gateThreshold)) {
    deps.logger.info({ relevance }, 'nothing relevant enough to answer from');
    abstain(NOT_FOUND, sources);
    return;
  }

  emit({ type: 'status', step: 'answering' });
  let isBusy = false;
  const writtenOut = isWrittenOut ? query : undefined;
  const askModel = (secondLook: boolean) =>
    readSentences(
      deps.llm.streamText(buildPrompt(question, sources, history, { secondLook, writtenOut }), {
        signal,
        schema: Answer,
        timeoutMs: FIRST_WORDS_TIMEOUT_MS,
        patienceMs: BUSY_PATIENCE_MS,
        onBusy: () => {
          if (!isBusy) emit({ type: 'status', step: 'busy' });
          isBusy = true;
        },
      }),
    );
  /**
   * Asks again if a yes or no question gets no answer although the passages fit it well. Not for
   * other questions, where a model that is asked twice may settle for something similar.
   */
  async function* sentencesOfAnswer() {
    let isEmpty = true;
    for await (const sentence of askModel(false)) {
      isEmpty = false;
      yield sentence;
    }
    const isWorthIt = isYesOrNo(question) && (relevance ?? 0) >= SECOND_LOOK_RELEVANCE;
    if (!isEmpty || !isWorthIt) return;
    deps.logger.info({ relevance }, 'no answer at first, looking again');
    yield* askModel(true);
  }

  const write = (text: string, marks = '') => {
    const addition = `${separator(previous, text)}${text}${marks && ` ${marks}`}`;
    previous = text;
    draft.content += addition;
    emit({ type: 'delta', text: addition });
  };

  let previous: string | undefined;
  let removed = 0;
  const gaps = new Set<string>();
  for await (const sentence of sentencesOfAnswer()) {
    signal.throwIfAborted();
    if (isBusy) emit({ type: 'status', step: 'answering' });
    isBusy = false;
    const text = withoutSourceIds(sentence, sources);
    if (GAP.test(text)) {
      if (numbersAreQuoted(text, [question])) gaps.add(text);
      continue;
    }
    // A number may be just outside of what the model quoted.
    const cited = [false, true]
      .map((widen) => verifyCitations(sentence, sources, draft.citations, widen))
      .find((citations) => isProven(text, question, citations));
    if (text === '' || !cited) {
      removed++;
      continue;
    }

    const added = cited.filter((citation) => !draft.citations.includes(citation));
    draft.citations.push(...added);
    if (added.length > 0) emitCitations(added);
    write(text, cited.map(({ position }) => `[${position}]`).join(''));
  }
  signal.throwIfAborted();

  if (removed > 0) deps.logger.info({ removed }, 'left out sentences that were not proven');
  if (draft.content === '') {
    abstain(NOT_FOUND, sources);
    return;
  }
  // What is missing only matters next to what was found.
  for (const gap of [...gaps].slice(0, MAX_GAPS)) write(gap);
  draft.status = 'answered';
}
