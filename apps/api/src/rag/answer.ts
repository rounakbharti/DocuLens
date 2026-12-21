import type { ChatEvent, Citation, Message } from '@doculens/shared';
import type { Llm } from '../ai/types.js';
import { Answer, buildPrompt, sourceId, type AnswerSentence, type Turn } from './prompt.js';
import { readSentences } from './read-answer.js';
import { hasReadyDocuments, retrieve, type RetrieveDeps, type Source } from './retrieve.js';
import { pageAt, verifyQuote } from './verify.js';

export const NOT_FOUND = 'I couldn’t find this in your documents.';
export const NOTHING_TO_SEARCH =
  'There is nothing to search yet. Upload a document, or wait until one is ready, and ask again.';

const FIRST_WORDS_TIMEOUT_MS = 12_000;

export interface AnswerDeps extends RetrieveDeps {
  llm: Llm;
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
  citations: AnswerCitation[];
  status: NonNullable<Message['status']>;
}

export const newDraft = (): AnswerDraft => ({ content: '', citations: [], status: 'interrupted' });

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
      known.find(isSame) ?? {
        position: known.length + isNew + 1,
        chunkId: source.chunkId,
        documentId: source.documentId,
        documentTitle: source.documentTitle,
        versionId: source.versionId,
        versionNo: source.versionNo,
        page: pageAt(source.pageOffsets ?? [], match.start) ?? source.pageStart,
        quote: match.text,
        section: source.section,
        passage: source.text,
      },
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
 * Answers a question from the user's documents. Each sentence is checked before it is sent: one
 * without a quote that is really in the documents is left out, and if none is left, the answer is
 * that the documents don't say.
 */
export async function answerQuestion(
  deps: AnswerDeps,
  { userId, text: question, documentIds, history }: Question,
  draft: AnswerDraft,
  emit: (event: ChatEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  const abstain = (content: string) => {
    draft.content = content;
    draft.status = 'abstained';
    emit({ type: 'delta', text: content });
  };

  if (!(await deps.db.withUser(userId, (tx) => hasReadyDocuments(tx, documentIds)))) {
    abstain(NOTHING_TO_SEARCH);
    return;
  }

  emit({ type: 'status', step: 'searching' });
  // Follow-ups such as "and for the second one?" only make sense with the question before them.
  const query = [history.at(-1)?.question, question].filter(Boolean).join('\n');
  const sources = await retrieve(deps, { userId, query, documentIds }, signal);
  if (sources.length === 0) {
    abstain(NOT_FOUND);
    return;
  }

  emit({ type: 'status', step: 'answering' });
  const stream = deps.llm.streamText(buildPrompt(question, sources, history), {
    signal,
    schema: Answer,
    timeoutMs: FIRST_WORDS_TIMEOUT_MS,
  });

  let previous: string | undefined;
  let removed = 0;
  for await (const sentence of readSentences(stream)) {
    signal.throwIfAborted();
    // Numbers in brackets are reserved for the citations added below.
    const text = sentence.text.replace(/\s*\[\s*S?\d+(\s*,\s*S?\d+)*\s*\]/g, '').trim();
    const cited = verifyCitations(sentence, sources, draft.citations);
    if (text === '' || cited.length === 0) {
      removed++;
      continue;
    }

    const added = cited.filter((citation) => !draft.citations.includes(citation));
    const marks = cited.map(({ position }) => `[${position}]`).join('');
    const addition = `${separator(previous, text)}${text} ${marks}`;
    previous = text;
    draft.content += addition;
    draft.citations.push(...added);
    if (added.length > 0) {
      emit({ type: 'citations', citations: added.map(({ chunkId: _, ...citation }) => citation) });
    }
    emit({ type: 'delta', text: addition });
  }
  signal.throwIfAborted();

  if (removed > 0) deps.logger.info({ removed }, 'left out sentences without a verified quote');
  if (draft.content === '') abstain(NOT_FOUND);
  else draft.status = 'answered';
}
