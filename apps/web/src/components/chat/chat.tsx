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
  type ReactNode,
} from 'react';
import { primaryButton, secondaryButton } from '@/components/button';
import { Icon } from '@/components/icons';
import { LogoMark } from '@/components/logo';
import { useHydrated } from '@/lib/use-hydrated';
import { Answer } from './answer';
import { QUESTION_ID, useChatState } from './chat-state';
import { ScopeChips, ScopePicker, useScope } from './scope';
import { useChat, withoutFailedAttempt } from './use-chat';

const SUGGESTIONS = 4;
const statusText = {
  searching: 'Searching your documents…',
  answering: 'Writing an answer…',
  busy: 'The AI service is busy, trying again…',
};

/** Puts the logo next to what DocuLens says. */
function Reply({ children }: { children: ReactNode }) {
  return (
    <div className="flex gap-3 sm:gap-4">
      <LogoMark className="mt-0.5 size-6 sm:size-7" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

function Question({ children }: { children: string }) {
  return (
    <p className="ml-auto w-fit max-w-[85%] animate-rise rounded-2xl rounded-br-md bg-brand px-4 py-2.5 leading-7 text-on-brand break-words whitespace-pre-wrap">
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
        className="flex-1 overflow-x-hidden overflow-y-auto px-4 sm:px-6"
      >
        {conversation && <h1 className="sr-only">{conversation.title}</h1>}
        {messages.length === 0 && !pending ? (
          <div className="mx-auto max-w-2xl animate-rise py-10 sm:py-20">
            <LogoMark className="size-12" />
            <h1 className="mt-6 font-serif text-4xl font-medium tracking-tight sm:text-5xl">
              Ask about your documents
            </h1>
            {searchable.length === 0 ? (
              <p className="mt-2 text-muted">
                None of your documents are ready yet.{' '}
                <Link href="/app" className="font-medium underline underline-offset-4">
                  Go to your documents
                </Link>
              </p>
            ) : (
              <p className="mt-2 text-muted">
                Every answer shows the passages it comes from. If your documents don’t cover a
                question, DocuLens says so.
              </p>
            )}
            {suggestions.length > 0 && (
              <ul aria-label="Suggested questions" className="mt-8 grid gap-3 sm:grid-cols-2">
                {suggestions.map((suggestion) => (
                  <li key={suggestion}>
                    <button
                      type="button"
                      onClick={() => void send(suggestion)}
                      className="group flex h-full w-full items-start justify-between gap-3 rounded-xl border border-line bg-surface p-4 text-left text-sm leading-6 font-medium shadow-card transition hover:border-brand-line hover:shadow-lift"
                    >
                      {suggestion}
                      <Icon
                        name="arrow"
                        className="mt-1 size-4 text-faint transition group-hover:translate-x-0.5 group-hover:text-brand-ink"
                      />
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
            className="mx-auto max-w-2xl space-y-8 py-8"
          >
            {visible.map(({ id, role, content, citations, status, retryAt }, i) =>
              role === 'user' ? (
                <Question key={id}>{content}</Question>
              ) : (
                <Reply key={id}>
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
                </Reply>
              ),
            )}
            {pending && (
              <>
                <Question>{pending.question}</Question>
                {pending.content ? (
                  <Reply>
                    <Answer
                      content={pending.content}
                      citations={pending.citations}
                      streaming
                      onOpenCitation={openCitation}
                    />
                  </Reply>
                ) : (
                  <Reply>
                    <div aria-hidden="true" className="animate-pulse space-y-3 pt-2">
                      <div className="h-3 w-11/12 rounded-full bg-line" />
                      <div className="h-3 w-2/3 rounded-full bg-line" />
                    </div>
                  </Reply>
                )}
              </>
            )}
          </div>
        )}
      </div>

      <form onSubmit={handleSubmit} className="px-4 pb-4 sm:px-6">
        <div className="mx-auto max-w-2xl">
          <p role="status" className="min-h-6 text-sm text-muted">
            {pending && statusText[pending.step]}
          </p>
          {failure && (
            <p role="alert" className="pb-2 text-sm text-danger">
              {failure}
            </p>
          )}
          <div className="rounded-2xl border border-line-strong bg-surface p-2 shadow-lift transition-colors focus-within:border-brand">
            <ScopeChips documents={searchable} scope={scope} />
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
