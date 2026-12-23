'use client';

import type { DocumentSummary } from '@doculens/shared';
import { createContext, useContext, useId, useRef, useState, type ReactNode } from 'react';
import { Icon } from '@/components/icons';
import { QUESTION_ID } from './chat-state';

interface Scope {
  /** The chosen documents. Empty means all of them. */
  selected: string[];
  setSelected: (ids: string[]) => void;
}

const ScopeContext = createContext<Scope>({ selected: [], setSelected: () => {} });

/** Keeps the choice of documents while moving between conversations. */
export function ScopeProvider({ children }: { children: ReactNode }) {
  const [selected, setSelected] = useState<string[]>([]);
  return <ScopeContext value={{ selected, setSelected }}>{children}</ScopeContext>;
}

/** The choice among the documents that can be searched. Deleted ones drop out of it. */
export function useScope(documents: DocumentSummary[]): Scope {
  const { selected, setSelected } = useContext(ScopeContext);
  return {
    selected: selected.filter((id) => documents.some((document) => document.id === id)),
    setSelected,
  };
}

interface ScopeProps {
  documents: DocumentSummary[];
  scope: Scope;
}

const nameOf = (count: number) => (count === 1 ? '1 document' : `${count} documents`);

/** From this many documents on, looking for one takes longer than typing a part of its name. */
const SEARCH_FROM = 6;

/** Says what is searched, and opens the list to choose from. */
export function ScopePicker({ documents, scope }: ScopeProps) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState('');
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  const { selected, setSelected } = scope;
  if (documents.length === 0) return <span />;

  const isLimited = selected.length > 0;
  const words = filter.trim().toLowerCase();
  const shown = documents.filter(({ title }) => title.toLowerCase().includes(words));

  function close() {
    setOpen(false);
    setFilter('');
  }

  return (
    <div
      className="relative min-w-0"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) close();
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open) return;
        close();
        button.current?.focus();
      }}
    >
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-describedby={`${id}-hint`}
        onClick={() => (open ? close() : setOpen(true))}
        className={`peer flex max-w-full items-center gap-2 rounded-full border px-3 py-1.5 text-sm transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
          isLimited
            ? 'border-brand-line bg-brand-soft text-brand-ink'
            : 'border-line-strong text-muted hover:bg-hover hover:text-ink'
        }`}
      >
        <Icon name="filter" />
        <span className="truncate">
          <span className="max-sm:sr-only">Searching: </span>
          <span className="font-medium">
            {isLimited
              ? `${selected.length} of ${nameOf(documents.length)}`
              : documents.length === 1
                ? nameOf(1)
                : `All ${nameOf(documents.length)}`}
          </span>
        </span>
        <Icon name="chevron" className={`size-4 transition ${open ? '' : 'rotate-180'}`} />
      </button>
      <span
        id={`${id}-hint`}
        role="tooltip"
        className={`pointer-events-none invisible absolute bottom-full left-0 z-10 mb-2 w-max max-w-64 rounded-lg bg-ink px-3 py-2 text-xs leading-5 text-surface ${
          open ? '' : 'peer-hover:visible peer-focus-visible:visible'
        }`}
      >
        Choose which documents to search
      </span>
      <fieldset
        id={`${id}-list`}
        hidden={!open}
        tabIndex={-1}
        className="absolute bottom-full left-0 z-20 mb-2 w-80 max-w-[calc(100vw-3rem)] rounded-xl border border-line bg-surface p-3 text-sm shadow-lift focus:outline-none"
      >
        <legend className="sr-only">Documents to search</legend>
        <p className="px-2 font-medium">Where should DocuLens look?</p>
        <p className="mt-0.5 px-2 text-muted">
          Tick the documents that your next answers may come from.
        </p>
        {documents.length >= SEARCH_FROM && (
          <input
            type="search"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            // Enter would send the question.
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.preventDefault();
            }}
            aria-label="Find a document"
            placeholder="Find a document"
            className="mt-3 w-full rounded-lg border border-line-strong bg-surface px-3 py-1.5 focus:border-brand focus:outline-none"
          />
        )}
        <div className="mt-2 max-h-56 overflow-y-auto">
          {words === '' && (
            <label className="flex items-center gap-2.5 rounded-lg px-2 py-2 font-medium hover:bg-hover">
              <input
                type="checkbox"
                checked={!isLimited}
                onChange={() => setSelected([])}
                className="size-4 accent-brand"
              />
              All documents
            </label>
          )}
          {shown.map((document) => (
            <label
              key={document.id}
              className="flex items-center gap-2.5 rounded-lg px-2 py-2 hover:bg-hover"
            >
              <input
                type="checkbox"
                checked={selected.includes(document.id)}
                onChange={(event) =>
                  setSelected(
                    event.target.checked
                      ? [...selected, document.id]
                      : selected.filter((other) => other !== document.id),
                  )
                }
                className="size-4 shrink-0 accent-brand"
              />
              <span className="truncate" title={document.title}>
                {document.title}
              </span>
            </label>
          ))}
          {shown.length === 0 && <p className="px-2 py-2 text-muted">No document has this name.</p>}
        </div>
        <div className="mt-2 flex items-center justify-between gap-3 border-t border-line px-2 pt-3">
          <span role="status" className="text-muted">
            {isLimited
              ? `${selected.length} of ${nameOf(documents.length)}`
              : 'Everything is searched'}
          </span>
          <button
            type="button"
            onClick={() => {
              close();
              button.current?.focus();
            }}
            className="rounded-lg px-2 py-1 font-medium text-brand-ink hover:bg-hover focus-visible:outline-2 focus-visible:outline-brand"
          >
            Done
          </button>
        </div>
      </fieldset>
    </div>
  );
}

/** The chosen documents, above the question. Shows nothing while all of them are searched. */
export function ScopeChips({ documents, scope: { selected, setSelected } }: ScopeProps) {
  if (selected.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5 px-2 pt-1 pb-2 text-xs">
      <span className="text-muted">Only searching</span>
      <ul aria-label="Documents that are searched" className="contents">
        {documents
          .filter(({ id }) => selected.includes(id))
          .map(({ id, title }) => (
            <li
              key={id}
              className="flex max-w-56 items-center gap-1 rounded-full bg-brand-soft py-1 pr-1 pl-2.5 font-medium text-brand-ink"
            >
              <span className="truncate">{title}</span>
              <button
                type="button"
                aria-label={`Remove ${title}`}
                onClick={() => {
                  setSelected(selected.filter((other) => other !== id));
                  // The button that had the focus is gone.
                  document.getElementById(QUESTION_ID)?.focus();
                }}
                className="rounded-full p-0.5 hover:bg-hover focus-visible:outline-2 focus-visible:outline-brand"
              >
                <Icon name="close" className="size-3.5" />
              </button>
            </li>
          ))}
      </ul>
      <button
        type="button"
        onClick={() => {
          setSelected([]);
          document.getElementById(QUESTION_ID)?.focus();
        }}
        className="rounded px-1.5 py-1 font-medium text-muted underline underline-offset-2 hover:text-ink"
      >
        Search all
      </button>
    </div>
  );
}
