'use client';

import {
  MAX_QUESTION_LENGTH,
  type ConversationDetail,
  type DocumentSummary,
} from '@doculens/shared';
import Link from 'next/link';
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { primaryButton, secondaryButton } from '@/components/button';
import { useHydrated } from '@/lib/use-hydrated';
import { Answer } from './answer';
import { QUESTION_ID, useChatState } from './chat-state';
import { ScopePicker, useScope } from './scope';
import { useChat, withoutFailedAttempt } from './use-chat';

const SUGGESTIONS = 4;
const statusText = {
  searching: 'Searching your documents…',
  answering: 'Writing an answer…',
};

function Question({ children }: { children: string }) {
  return (
    <p className="ml-auto w-fit max-w-[85%] rounded-2xl bg-stone-200 px-4 py-2.5 leading-7 break-words whitespace-pre-wrap">
      {children}
    </p>
  );
}

interface ChatProps {
  /** Left out for a new conversation. */
  conversation?: ConversationDetail;
  documents: DocumentSummary[];
}

export function Chat({ conversation, documents }: ChatProps) {
  const { messages, pending, failure, movingTo, ask, stop } = useChat(conversation);
  const { draft: question, setDraft: setQuestion, sendDraftInRef, openCitation } = useChatState();
  // What is typed before React takes over would be lost.
  const ready = useHydrated();
  const list = useRef<HTMLDivElement>(null);
  const followsAnswer = useRef(true);

  const searchable = documents.filter((document) => document.activeVersion);
  const scope = useScope(searchable);
  const inScope = searchable.filter(
    ({ id }) => scope.selected.length === 0 || scope.selected.includes(id),
  );
  const suggestions = [
    ...new Set(inScope.flatMap((document) => document.suggestedQuestions)),
  ].slice(0, SUGGESTIONS);

  // An attempt that is being repeated is on its way out.
  const visible = pending ? withoutFailedAttempt(messages, pending.question) : messages;
  const lastQuestion = messages.at(-2)?.content;

  // Keeps the newest text in view, unless the reader has scrolled up.
  useLayoutEffect(() => {
    const element = list.current;
    if (element && followsAnswer.current) element.scrollTop = element.scrollHeight;
  }, [messages, pending]);

  async function send(text: string) {
    const content = text.trim();
    if (!content || pending) return;
    if (movingTo) {
      // This page is about to go, and would take the answer with it.
      setQuestion(content);
      sendDraftInRef.current = movingTo;
      return;
    }
    followsAnswer.current = true;
    setQuestion('');
    const accepted = await ask(content, scope.selected.length > 0 ? scope.selected : undefined);
    // Gives the question back, unless another one was typed in the meantime.
    if (!accepted) setQuestion((current) => current || content);
  }

  const sendWaitingDraft = useEffectEvent(() => {
    if (!conversation || sendDraftInRef.current !== conversation.id) return;
    sendDraftInRef.current = undefined;
    void send(question);
  });
  useEffect(() => {
    const timer = setTimeout(sendWaitingDraft);
    return () => clearTimeout(timer);
  }, []);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void send(question);
  }

  function handleKeyDown(event: KeyboardEvent) {
    // Enter also confirms a word while typing in languages such as Japanese.
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    void send(question);
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div
        ref={list}
        onScroll={({ currentTarget: element }) => {
          followsAnswer.current =
            element.scrollHeight - element.scrollTop - element.clientHeight < 80;
        }}
        className="flex-1 overflow-y-auto px-4 sm:px-6"
      >
        {conversation && <h1 className="sr-only">{conversation.title}</h1>}
        {messages.length === 0 && !pending ? (
          <div className="mx-auto max-w-2xl py-16">
            <h1 className="text-2xl font-semibold tracking-tight">Ask about your documents</h1>
            {searchable.length === 0 ? (
              <p className="mt-2 text-stone-600">
                None of your documents are ready yet.{' '}
                <Link href="/app" className="font-medium underline underline-offset-4">
                  Go to your documents
                </Link>
              </p>
            ) : (
              <p className="mt-2 text-stone-600">
                Every answer shows the passages it comes from. If your documents don’t cover a
                question, DocuLens says so.
              </p>
            )}
            {suggestions.length > 0 && (
              <ul aria-label="Suggested questions" className="mt-6 space-y-2">
                {suggestions.map((suggestion) => (
                  <li key={suggestion}>
                    <button
                      type="button"
                      onClick={() => void send(suggestion)}
                      className="w-full rounded-lg border border-stone-200 bg-white px-4 py-3 text-left text-sm hover:border-stone-400 focus-visible:outline-2 focus-visible:outline-stone-900"
                    >
                      {suggestion}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <div
            role="log"
            aria-label="Conversation"
            aria-busy={pending !== undefined}
            className="mx-auto max-w-2xl space-y-6 py-8"
          >
            {visible.map(({ id, role, content, citations, status, retryAt }, i) =>
              role === 'user' ? (
                <Question key={id}>{content}</Question>
              ) : (
                <div key={id}>
                  <Answer
                    content={content}
                    citations={citations}
                    status={status}
                    retryAt={retryAt}
                    onOpenCitation={openCitation}
                    onRetry={
                      i === messages.length - 1 && lastQuestion && !pending
                        ? () => void send(lastQuestion)
                        : undefined
                    }
                  />
                </div>
              ),
            )}
            {pending && (
              <>
                <Question>{pending.question}</Question>
                {pending.content && (
                  <div>
                    <Answer
                      content={pending.content}
                      citations={pending.citations}
                      onOpenCitation={openCitation}
                    />
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>

      <form onSubmit={handleSubmit} className="px-4 pb-4 sm:px-6">
        <div className="mx-auto max-w-2xl">
          <p role="status" className="min-h-6 text-sm text-stone-600">
            {pending && statusText[pending.step]}
          </p>
          {failure && (
            <p role="alert" className="pb-2 text-sm text-red-700">
              {failure}
            </p>
          )}
          <div className="rounded-xl border border-stone-300 bg-white p-2 focus-within:border-stone-900">
            <textarea
              id={QUESTION_ID}
              value={question}
              readOnly={!ready}
              onChange={(event) => setQuestion(event.target.value)}
              onKeyDown={handleKeyDown}
              maxLength={MAX_QUESTION_LENGTH}
              rows={1}
              autoFocus
              aria-label="Your question"
              placeholder="Ask a question"
              className="field-sizing-content max-h-48 w-full resize-none px-2 py-1.5 leading-6 focus:outline-none"
            />
            <div className="mt-1 flex items-center justify-between gap-3">
              <ScopePicker documents={searchable} scope={scope} />
              {pending ? (
                <button type="button" onClick={stop} className={secondaryButton}>
                  Stop
                </button>
              ) : (
                <button type="submit" disabled={!question.trim()} className={primaryButton}>
                  Ask
                </button>
              )}
            </div>
          </div>
        </div>
      </form>
    </div>
  );
}
