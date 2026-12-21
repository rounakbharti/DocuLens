'use client';

import type { DocumentSummary } from '@doculens/shared';
import { createContext, useContext, useId, useState, type ReactNode } from 'react';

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

export function ScopePicker({ documents, scope }: { documents: DocumentSummary[]; scope: Scope }) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const { selected, setSelected } = scope;

  const label =
    selected.length === 0
      ? 'All documents'
      : selected.length === 1
        ? documents.find(({ id }) => id === selected[0])?.title
        : `${selected.length} documents`;

  return (
    <div
      className="relative min-w-0"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') setOpen(false);
      }}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen(!open)}
        className="block max-w-full truncate rounded-lg px-2 py-1.5 text-sm text-stone-600 hover:bg-stone-100 hover:text-stone-900 focus-visible:outline-2 focus-visible:outline-stone-900"
      >
        Searching: <span className="font-medium">{label}</span>
      </button>
      <fieldset
        id={listId}
        hidden={!open}
        tabIndex={-1}
        className="absolute bottom-full left-0 z-10 mb-1 max-h-72 w-72 overflow-y-auto rounded-lg border border-stone-200 bg-white p-2 text-sm shadow-lg focus:outline-none"
      >
        <legend className="sr-only">Documents to search</legend>
        <label className="flex items-center gap-2 rounded px-2 py-1.5 hover:bg-stone-100">
          <input
            type="checkbox"
            checked={selected.length === 0}
            onChange={() => setSelected([])}
            className="accent-stone-900"
          />
          All documents
        </label>
        {documents.map(({ id, title }) => (
          <label
            key={id}
            className="flex items-center gap-2 rounded px-2 py-1.5 hover:bg-stone-100"
          >
            <input
              type="checkbox"
              checked={selected.includes(id)}
              onChange={(event) =>
                setSelected(
                  event.target.checked
                    ? [...selected, id]
                    : selected.filter((other) => other !== id),
                )
              }
              className="accent-stone-900"
            />
            <span className="truncate">{title}</span>
          </label>
        ))}
      </fieldset>
    </div>
  );
}
