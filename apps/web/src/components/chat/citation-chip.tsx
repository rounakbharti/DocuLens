'use client';

import type { Citation } from '@doculens/shared';
import { useId, useState } from 'react';
import { isDeleted, isNewerVersion, sourceName } from './source-name';

const PREVIEW_WIDTH = 320;
const MARGIN = 12;

type Place = { left: number } & ({ top: number } | { bottom: number });

/** Above the chip if there is more room, and never outside of the window. */
function placeNextTo(chip: DOMRect): Place {
  const left = Math.max(
    MARGIN,
    Math.min(
      chip.left + chip.width / 2 - PREVIEW_WIDTH / 2,
      window.innerWidth - PREVIEW_WIDTH - MARGIN,
    ),
  );
  return chip.top > window.innerHeight / 2
    ? { left, bottom: window.innerHeight - chip.top + 8 }
    : { left, top: chip.bottom + 8 };
}

interface CitationChipProps {
  citation: Citation;
  onOpen: () => void;
}

/** The number of a source. Shows the quote on hover and focus, and opens the source on click. */
export function CitationChip({ citation, onOpen }: CitationChipProps) {
  const id = useId();
  const [place, setPlace] = useState<Place>();
  const deleted = isDeleted(citation);
  const show = (chip: Element) => setPlace(placeNextTo(chip.getBoundingClientRect()));
  const hide = () => setPlace(undefined);

  return (
    <>
      <button
        type="button"
        onClick={() => {
          hide();
          onOpen();
        }}
        onPointerEnter={({ pointerType, currentTarget }) => {
          if (pointerType === 'mouse') show(currentTarget);
        }}
        onPointerLeave={hide}
        onFocus={({ currentTarget }) => {
          // Not when the focus comes back from a source that was opened with the mouse.
          if (currentTarget.matches(':focus-visible')) show(currentTarget);
        }}
        onBlur={hide}
        onKeyDown={({ key }) => {
          if (key === 'Escape') hide();
        }}
        aria-label={`Source ${citation.position}: ${sourceName(citation)}`}
        aria-describedby={place && !deleted ? id : undefined}
        className={`mx-0.5 inline-flex h-5 min-w-5 items-center justify-center gap-1 rounded-full px-1.5 align-text-top text-xs font-semibold whitespace-nowrap tabular-nums transition-colors hover:bg-brand hover:text-on-brand ${deleted ? 'border border-dashed border-line-strong text-muted' : 'bg-brand-soft text-brand-ink'}`}
      >
        {deleted ? 'Source deleted' : citation.position}
        {isNewerVersion(citation) && <span className="font-normal">v{citation.versionNo}</span>}
      </button>
      {place && !deleted && (
        <span
          id={id}
          role="tooltip"
          style={{ ...place, width: PREVIEW_WIDTH }}
          className="pointer-events-none fixed z-20 block animate-appear rounded-xl border border-line bg-surface p-4 text-left text-sm shadow-float"
        >
          <span className="flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate font-semibold">{citation.documentTitle}</span>
            {citation.page !== null && (
              <span className="rounded-full bg-brand-soft px-2 py-0.5 text-xs font-medium text-brand-ink">
                Page {citation.page}
              </span>
            )}
          </span>
          <span className="mt-2 line-clamp-4 border-l-2 border-mark pl-3 font-serif text-base leading-6 text-muted">
            {citation.quote}
          </span>
        </span>
      )}
    </>
  );
}
