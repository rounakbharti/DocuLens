import type { ChatEvent, Citation, Message } from '@doculens/shared';
import type { Llm } from '../ai/types.js';
import { searchQuery } from './follow-up.js';
import { numbersAreQuoted, quotedHeaders } from './numbers.js';
import { Answer, buildPrompt, sourceId, type AnswerSentence, type Turn } from './prompt.js';
import { readSentences } from './read-answer.js';
import { hasReadyDocuments, retrieve, type RetrieveDeps, type Source } from './retrieve.js';
import { pageAt, verifyQuote } from './verify.js';

export const NOT_FOUND = 'I couldn’t find this in your documents.';
export const NOTHING_TO_SEARCH =
  'There is nothing to search yet. Upload a document, or wait until one is ready, and ask again.';

const FIRST_WORDS_TIMEOUT_MS = 12_000;
const RELATED_PASSAGES = 3;
const EXCERPT_LENGTH = 200;
const MAX_GAPS = 2;

/**
 * The only kind of sentence that may go without a citation. It can't hold a number or a second
 * clause, so that nothing unproven gets in with it.
 */
const GAP =
  /^The documents don[’']t say (?!.*\b(but|however|although|though|because|so|since)\b)[^.!?,;:\d[\](){}<>*\n]{3,150}\.$/i;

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

/** The citations of a sentence whose quotes are really there. A repeated quote keeps its number. */
function verifyCitations(
  sentence: AnswerSentence,
  sources: Source[],
  known: AnswerCitation[],
): AnswerCitation[] {
  const verified: AnswerCitation[] = [];
  for (const { source: id, quote } of sentence.citations) {
    const source = sources.find((_, i) => sourceId(i) === id.trim());
    const match = source && verifyQuote(quote, source.text);
    if (!match) continue;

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
    emit({ type: 'citations', citations: citations.map(({ chunkId: _, ...rest }) => rest) });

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
  const query = await searchQuery(deps, question, history, signal);
  const { sources, relevance } = await retrieve(deps, { userId, query, documentIds }, signal);
  if (sources.length === 0 || (relevance !== undefined && relevance < deps.gateThreshold)) {
    deps.logger.info({ relevance }, 'nothing relevant enough to answer from');
    abstain(NOT_FOUND, sources);
    return;
  }

  emit({ type: 'status', step: 'answering' });
  const stream = deps.llm.streamText(buildPrompt(question, sources, history), {
    signal,
    schema: Answer,
    timeoutMs: FIRST_WORDS_TIMEOUT_MS,
  });

  const write = (text: string, marks = '') => {
    const addition = `${separator(previous, text)}${text}${marks && ` ${marks}`}`;
    previous = text;
    draft.content += addition;
    emit({ type: 'delta', text: addition });
  };

  let previous: string | undefined;
  let removed = 0;
  const gaps = new Set<string>();
  for await (const sentence of readSentences(stream)) {
    signal.throwIfAborted();
    // Numbers in brackets are reserved for the citations added below.
    const text = sentence.text.replace(/\s*\[\s*S?\d+(\s*,\s*S?\d+)*\s*\]/g, '').trim();
    if (GAP.test(text)) {
      gaps.add(text);
      continue;
    }
    const cited = verifyCitations(sentence, sources, draft.citations);
    const evidence = cited.flatMap(({ quote, passage }) =>
      quote === null ? [] : [quote, ...quotedHeaders(text, quote, passage ?? '')],
    );
    if (text === '' || cited.length === 0 || !numbersAreQuoted(text, evidence)) {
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
