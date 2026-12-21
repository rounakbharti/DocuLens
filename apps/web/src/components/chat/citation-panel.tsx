import type { Citation } from '@doculens/shared';
import type { ReactNode } from 'react';
import { primaryButton, secondaryButton } from '@/components/button';
import { Dialog } from '@/components/dialog';

const scrollTo = (element: HTMLElement | null) => element?.scrollIntoView({ block: 'center' });

/** Marks the quoted parts of a passage. They are in order, and copied from it word for word. */
function highlight(passage: string, quote: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let end = 0;
  for (const part of quote.split(' … ')) {
    const start = passage.indexOf(part, end);
    if (start === -1) continue;
    nodes.push(
      passage.slice(end, start),
      <mark
        key={start}
        ref={nodes.length === 0 ? scrollTo : undefined}
        className="rounded-sm bg-amber-200 text-stone-900"
      >
        {part}
      </mark>,
    );
    end = start + part.length;
  }
  return [...nodes, passage.slice(end)];
}

interface CitationPanelProps {
  citation: Citation;
  /** Set for a passage that came close but holds no answer. */
  related: boolean;
  onClose: () => void;
}

/** Shows where a part of an answer comes from. */
export function CitationPanel({ citation, related, onClose }: CitationPanelProps) {
  const { documentId, documentTitle, versionId, versionNo, page, quote, section, passage } =
    citation;
  const details = [
    versionNo !== null && `Version ${versionNo}`,
    page !== null && `Page ${page}`,
    section,
  ].filter(Boolean);

  return (
    <Dialog
      title={documentTitle}
      side
      onClose={onClose}
      actions={
        <>
          {documentId && versionId && (
            <a
              href={`/api/documents/${documentId}/versions/${versionId}/file${page === null ? '' : `#page=${page}`}`}
              target="_blank"
              rel="noreferrer"
              className={primaryButton}
            >
              {page === null ? 'Open original' : `Open original at page ${page}`}
            </a>
          )}
          <button type="button" onClick={onClose} className={secondaryButton}>
            Close
          </button>
        </>
      }
    >
      {related && <p className="mb-2 font-medium">This passage doesn’t answer your question.</p>}
      {details.length > 0 && <p>{details.join(' · ')}</p>}
      {quote === null ? (
        <p className="mt-4">This document was deleted, so the quote is no longer available.</p>
      ) : (
        <blockquote className="mt-4 rounded-lg border border-stone-200 bg-stone-50 px-4 py-3 leading-7 whitespace-pre-wrap text-stone-800">
          {related ? (passage ?? quote) : highlight(passage ?? quote, quote)}
        </blockquote>
      )}
      {quote !== null && passage === null && (
        <p className="mt-3">
          A newer version has replaced this one since the answer was written. This is the quote as
          it was.
        </p>
      )}
    </Dialog>
  );
}
