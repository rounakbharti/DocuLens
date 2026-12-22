import type { Citation } from '@doculens/shared';
import { primaryButton, secondaryButton } from '@/components/button';
import { Dialog } from '@/components/dialog';
import { Passage } from './passage';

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
      title={documentTitle ?? 'Source deleted'}
      side="right"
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
        <p className="mt-4">
          {documentId
            ? 'The version that this quote came from was deleted, and the quote with it.'
            : 'You deleted the document that this part of the answer came from. Its name and the quote were removed with it.'}
        </p>
      ) : (
        <blockquote className="mt-4">
          <Passage text={passage ?? quote} quote={related ? undefined : quote} />
        </blockquote>
      )}
      {quote !== null && passage === null && (
        <p className="mt-3">
          The text around this quote is no longer available. This is the quote as it was when the
          answer was written.
        </p>
      )}
    </Dialog>
  );
}
