import type { Citation, Message } from '@doculens/shared';
import { useId } from 'react';
import Markdown, { type Components } from 'react-markdown';

interface AnswerProps {
  content: string;
  citations: Citation[];
  status?: Message['status'];
  /** `related` is true for a passage that came close but holds no answer. */
  onOpenCitation: (citation: Citation, related?: boolean) => void;
}

const CITATION_LINK = '#citation-';

/** The document or the version that was quoted is gone. */
const isDeleted = ({ quote }: Citation) => quote === null;

const isNewerVersion = ({ versionNo }: Citation) => versionNo !== null && versionNo > 1;

function sourceName(citation: Citation) {
  if (isDeleted(citation)) return 'deleted';
  const version = isNewerVersion(citation) ? ` v${citation.versionNo}` : '';
  const page = citation.page === null ? '' : `, page ${citation.page}`;
  return `${citation.documentTitle}${version}${page}`;
}

/** For when there is no answer. */
function NoAnswer({ content, citations, onOpenCitation }: AnswerProps) {
  const passages = citations.filter((citation) => !isDeleted(citation));
  return (
    <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3">
      <p className="font-medium text-amber-950">{content}</p>
      <p className="mt-1 text-sm text-amber-900">
        DocuLens only answers from your documents. Try other words, or check which documents are
        selected.
      </p>
      {passages.length > 0 && (
        <details className="mt-3 border-t border-amber-200 pt-3 text-sm text-amber-950">
          <summary className="cursor-pointer rounded font-medium focus-visible:outline-2 focus-visible:outline-amber-900">
            Closest passages I found
          </summary>
          <p className="mt-2 text-amber-900">These don’t answer your question.</p>
          <ul className="mt-2 space-y-2">
            {passages.map((citation) => (
              <li key={citation.position}>
                <button
                  type="button"
                  onClick={() => onOpenCitation(citation, true)}
                  className="w-full rounded-md border border-amber-200 bg-white px-3 py-2 text-left hover:border-amber-400 focus-visible:outline-2 focus-visible:outline-amber-900"
                >
                  <span className="font-medium">{sourceName(citation)}</span>
                  <span className="mt-0.5 line-clamp-2 text-stone-600">{citation.quote}</span>
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function VerifiedLabel() {
  const id = useId();
  return (
    <span className="group relative mt-3 inline-block">
      <button
        type="button"
        aria-describedby={id}
        className="flex cursor-help items-center gap-1 rounded text-xs text-stone-500 focus-visible:outline-2 focus-visible:outline-stone-900"
      >
        <svg viewBox="0 0 16 16" aria-hidden="true" className="size-3.5 fill-none stroke-current">
          <path d="m3 8.5 3.5 3.5L13 4.5" strokeWidth="2" strokeLinecap="round" />
        </svg>
        Verified quotes
      </button>
      <span
        id={id}
        role="tooltip"
        className="invisible absolute top-full left-0 z-10 mt-1 w-64 rounded-lg bg-stone-900 px-3 py-2 text-xs leading-5 text-white group-focus-within:visible group-hover:visible"
      >
        Every quote was looked up in your document and is really there. Open a source to judge for
        yourself what it means.
      </span>
    </span>
  );
}

/** An answer in Markdown. Its [1] markers become buttons that open the source. */
export function Answer(props: AnswerProps) {
  const { content, citations, status, onOpenCitation } = props;
  if (status === 'abstained') return <NoAnswer {...props} />;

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
      const deleted = isDeleted(citation);
      return (
        <button
          type="button"
          onClick={() => onOpenCitation(citation)}
          aria-label={`Source ${citation.position}: ${sourceName(citation)}`}
          title={deleted ? undefined : sourceName(citation)}
          className={`mx-0.5 inline-flex h-5 min-w-5 items-center justify-center gap-1 rounded px-1 align-text-top text-xs font-medium whitespace-nowrap tabular-nums hover:bg-stone-900 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-stone-900 ${deleted ? 'border border-dashed border-stone-400 text-stone-600' : 'bg-stone-200 text-stone-800'}`}
        >
          {deleted ? 'Source deleted' : citation.position}
          {isNewerVersion(citation) && <span className="font-normal">v{citation.versionNo}</span>}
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
      {status === 'answered' && citations.some((citation) => !isDeleted(citation)) && (
        <VerifiedLabel />
      )}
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
