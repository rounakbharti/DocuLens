'use client';

import { useId, useRef, useState } from 'react';
import { useHydrated } from '@/lib/use-hydrated';

type MenuItem = { label: string; danger?: boolean } & ({ href: string } | { onSelect: () => void });

const itemClass =
  'block w-full px-4 py-2 text-left text-sm hover:bg-stone-100 focus-visible:bg-stone-100 focus-visible:outline-none';

/** A button that reveals a short list of actions. */
export function Menu({ label, items }: { label: string; items: MenuItem[] }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const ready = useHydrated();

  function close() {
    setOpen(false);
    button.current?.focus();
  }

  return (
    <div
      className="relative"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) close();
      }}
    >
      <button
        ref={button}
        type="button"
        aria-label={label}
        disabled={!ready}
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen(!open)}
        className="flex size-9 items-center justify-center rounded-lg text-stone-600 hover:bg-stone-100 hover:text-stone-900 focus-visible:outline-2 focus-visible:outline-stone-900"
      >
        <svg viewBox="0 0 20 20" fill="currentColor" className="size-5" aria-hidden="true">
          <circle cx="4" cy="10" r="1.5" />
          <circle cx="10" cy="10" r="1.5" />
          <circle cx="16" cy="10" r="1.5" />
        </svg>
      </button>
      <ul
        id={listId}
        hidden={!open}
        // Safari doesn't focus a button on click. This keeps the focus inside, and the menu open.
        tabIndex={-1}
        className="absolute right-0 z-10 mt-1 w-48 rounded-lg border border-stone-200 bg-white py-1 shadow-lg focus:outline-none"
      >
        {items.map((item) => {
          const className = `${itemClass} ${item.danger ? 'text-red-700' : ''}`;
          return (
            <li key={item.label}>
              {'href' in item ? (
                <a
                  href={item.href}
                  target="_blank"
                  rel="noreferrer"
                  onClick={close}
                  className={className}
                >
                  {item.label}
                </a>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    close();
                    item.onSelect();
                  }}
                  className={className}
                >
                  {item.label}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
