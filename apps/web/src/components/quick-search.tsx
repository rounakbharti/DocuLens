'use client';

import { ConversationList, DocumentList } from '@doculens/shared';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { apiRequest } from '@/lib/api';
import { useHydrated } from '@/lib/use-hydrated';
import { Icon } from './icons';

interface Target {
  label: string;
  kind: string;
  icon: 'arrow' | 'chat' | 'file' | 'plus';
  href: string;
}

const pages: Target[] = [
  { label: 'New conversation', kind: 'Action', icon: 'plus', href: '/app/chat' },
  { label: 'Documents', kind: 'Page', icon: 'arrow', href: '/app' },
  { label: 'Settings', kind: 'Page', icon: 'arrow', href: '/app/settings' },
];
const MAX_RESULTS = 8;

async function loadTargets(): Promise<Target[]> {
  const [conversations, documents] = await Promise.all([
    apiRequest('GET', '/conversations').then((body) => ConversationList.parse(body).conversations),
    apiRequest('GET', '/documents').then((body) => DocumentList.parse(body).documents),
  ]);
  return [
    ...conversations.map(({ id, title }) => ({
      label: title,
      kind: 'Conversation',
      icon: 'chat' as const,
      href: `/app/chat/${id}`,
    })),
    ...documents.map(({ id, title }) => ({
      label: title,
      kind: 'Document',
      icon: 'file' as const,
      href: `/app?open=${id}`,
    })),
  ];
}

function SearchDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const listId = useId();
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<Target[]>([]);
  const [selected, setSelected] = useState(0);

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    // Without them, the pages can still be reached.
    loadTargets().then(setFound, () => {});
  }, []);

  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const results = [...pages, ...found]
    .filter(({ label }) => words.every((word) => label.toLowerCase().includes(word)))
    .slice(0, MAX_RESULTS);
  const current = Math.min(selected, results.length - 1);

  function go({ href }: Target) {
    dialog.current?.close();
    router.push(href);
  }

  function handleKeyDown(event: KeyboardEvent) {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    const target = results[current];
    if (step && results.length > 0) {
      event.preventDefault();
      setSelected((current + step + results.length) % results.length);
    } else if (event.key === 'Enter' && !event.nativeEvent.isComposing && target) {
      event.preventDefault();
      go(target);
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-label="Search and jump"
      onClose={onClose}
      onClick={({ target, currentTarget }) => {
        if (target === currentTarget) currentTarget.close();
      }}
      className="mx-auto mt-[12vh] w-[calc(100vw-2rem)] max-w-xl animate-rise overflow-hidden rounded-2xl border border-line bg-surface text-ink shadow-float backdrop:bg-black/40 backdrop:backdrop-blur-sm"
    >
      <div className="flex items-center gap-3 border-b border-line px-4">
        <Icon name="search" className="size-4.5 text-faint" />
        <input
          autoFocus
          role="combobox"
          aria-label="Search documents and conversations"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={results[current] && `${listId}-${current}`}
          autoComplete="off"
          placeholder="Search documents and conversations"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setSelected(0);
          }}
          onKeyDown={handleKeyDown}
          className="min-w-0 flex-1 bg-transparent py-4 placeholder:text-faint focus:outline-none"
        />
        <kbd className="rounded border border-line px-1.5 py-0.5 font-sans text-xs text-faint">
          Esc
        </kbd>
      </div>
      <ul id={listId} role="listbox" aria-label="Results" className="p-2">
        {results.map((target, i) => (
          <li
            key={target.href}
            id={`${listId}-${i}`}
            role="option"
            aria-selected={i === current}
            onPointerMove={() => setSelected(i)}
            onClick={() => go(target)}
            className="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-muted aria-selected:bg-brand-soft aria-selected:text-brand-ink"
          >
            <Icon name={target.icon} />
            <span className="min-w-0 flex-1 truncate font-medium text-ink">{target.label}</span>
            <span className="text-xs">{target.kind}</span>
          </li>
        ))}
      </ul>
      <p role="status" className="px-5 pb-4 text-sm text-muted empty:hidden">
        {results.length === 0 && 'Nothing has this name.'}
      </p>
    </dialog>
  );
}

/** Finds documents and conversations by name. Opens with Ctrl+K or Cmd+K from anywhere. */
export function QuickSearch() {
  const [open, setOpen] = useState(false);
  const ready = useHydrated();

  useEffect(() => {
    function handleKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key.toLowerCase() !== 'k' || !(event.ctrlKey || event.metaKey)) return;
      event.preventDefault();
      // Not on top of another dialog.
      if (!document.querySelector('dialog[open]')) setOpen(true);
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  return (
    <>
      <button
        type="button"
        disabled={!ready}
        onClick={() => setOpen(true)}
        aria-keyshortcuts="Control+K Meta+K"
        className="flex h-9 items-center gap-2 rounded-lg px-2.5 text-sm text-faint transition-colors hover:bg-hover hover:text-ink lg:w-52 lg:border lg:border-line lg:bg-sunken"
      >
        <Icon name="search" className="size-4.5 lg:size-4" />
        <span className="sr-only flex-1 text-left lg:not-sr-only">Search</span>
        <kbd aria-hidden="true" className="hidden font-sans text-xs lg:block">
          Ctrl K
        </kbd>
      </button>
      {open && <SearchDialog onClose={() => setOpen(false)} />}
    </>
  );
}
