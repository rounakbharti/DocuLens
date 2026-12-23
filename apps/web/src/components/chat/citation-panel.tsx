import type { Citation } from '@doculens/shared';
import { primaryButton, secondaryButton } from '@/components/button';
import { Dialog } from '@/components/dialog';
import { Icon } from '@/components/icons';
import { Passage } from './passage';

interface CitationPanelProps {
  citation: Citation;
  /** Set for a passage that came close, but that no answer could be confirmed from. */
  related: boolean;
  onClose: () => void;
}

/** Shows where a part of an answer comes from. */
export function CitationPanel({ citation, related, onClose }: CitationPanelProps) {
  const { documentId, documentTitle, versionId, versionNo, page, quote, section, passage } =
    citation;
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
              <Icon name="open" />
              {page === null ? 'Open original' : `Open original at page ${page}`}
            </a>
          )}
          <button type="button" onClick={onClose} className={secondaryButton}>
            Close
          </button>
        </>
      }
    >
      {related && (
        <p className="mb-2 font-medium">
          I couldn’t confirm an answer from this passage. Check it yourself.
        </p>
      )}
      <p className="flex flex-wrap items-center gap-2 text-xs font-medium">
        {page !== null && (
          <span className="rounded-full bg-brand-soft px-2.5 py-1 text-brand-ink">Page {page}</span>
        )}
        {versionNo !== null && (
          <span className="rounded-full bg-hover px-2.5 py-1">Version {versionNo}</span>
        )}
      </p>
      {section && <p className="mt-3 text-faint">{section}</p>}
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
