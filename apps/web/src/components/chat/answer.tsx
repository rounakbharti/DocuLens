import type { Citation, Message } from '@doculens/shared';
import Markdown, { type Components } from 'react-markdown';

interface AnswerProps {
  content: string;
  citations: Citation[];
  status?: Message['status'];
  onOpenCitation: (citation: Citation) => void;
}

const CITATION_LINK = '#citation-';

/** An answer in Markdown. Its [1] markers become buttons that open the source. */
export function Answer({ content, citations, status, onOpenCitation }: AnswerProps) {
  if (status === 'abstained') {
    return (
      <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3">
        <p className="font-medium text-amber-950">{content}</p>
        <p className="mt-1 text-sm text-amber-900">
          DocuLens only answers from your documents. Try other words, or check which documents are
          selected.
        </p>
      </div>
    );
  }

  const linked = content.replace(/\[(\d+)\]/g, (marker, position: string) =>
    citations.some((citation) => citation.position === Number(position))
      ? `[${position}](${CITATION_LINK}${position})`
      : marker,
  );
  const components: Components = {
    a({ href, children }) {
      const citation =
        href?.startsWith(CITATION_LINK) &&
        citations.find(({ position }) => position === Number(href.slice(CITATION_LINK.length)));
      if (!citation) {
        return (
          <a href={href} target="_blank" rel="noopener noreferrer nofollow" className="underline">
            {children}
          </a>
        );
      }
      const page = citation.page === null ? '' : `, page ${citation.page}`;
      return (
        <button
          type="button"
          onClick={() => onOpenCitation(citation)}
          aria-label={`Source ${citation.position}: ${citation.documentTitle}${page}`}
          title={`${citation.documentTitle}${page}`}
          className="mx-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded bg-stone-200 px-1 align-text-top text-xs font-medium text-stone-800 tabular-nums hover:bg-stone-900 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-stone-900"
        >
          {citation.position}
        </button>
      );
    },
  };

  return (
    <>
      <div className="space-y-3 leading-7 break-words [&_ol]:list-decimal [&_ol]:pl-6 [&_ul]:list-disc [&_ul]:pl-6">
        {/* Raw HTML is never rendered, and an image could send data to whoever hosts it. */}
        <Markdown components={components} disallowedElements={['img']}>
          {linked}
        </Markdown>
      </div>
      {status === 'interrupted' && (
        <p className="mt-2 text-sm text-stone-500">This answer was stopped before it was done.</p>
      )}
      {status === 'error' && (
        <p className="mt-2 text-sm text-red-700">
          Something went wrong while answering. Try asking again.
        </p>
      )}
    </>
  );
}
