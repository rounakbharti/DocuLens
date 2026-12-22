import type { Citation, Message } from '@doculens/shared';
import { useId } from 'react';
import Markdown, { type Components } from 'react-markdown';
import { secondaryButton } from '@/components/button';
import { Icon } from '@/components/icons';
import { LocalTime } from '@/components/local-time';
import { CitationChip } from './citation-chip';
import { isDeleted, sourceName } from './source-name';

interface AnswerProps {
  content: string;
  citations: Citation[];
  status?: Message['status'];
  /** Set while more of the answer is on its way. */
  streaming?: boolean;
  /** When there is a new AI quota, if there is no answer because it was used up. */
  retryAt?: Message['retryAt'];
  /** Asks the question again. Left out where that would come out of order. */
  onRetry?: (() => void) | undefined;
  /** `related` is true for a passage that came close but holds no answer. */
  onOpenCitation: (citation: Citation, related?: boolean) => void;
}

const CITATION_LINK = '#citation-';

/** For when there is no answer. */
function NoAnswer({ content, citations, onOpenCitation }: AnswerProps) {
  const passages = citations.filter((citation) => !isDeleted(citation));
  return (
    <div className="rounded-2xl border border-dashed border-line-strong bg-sunken p-5">
      <p className="flex gap-3 font-medium">
        <Icon name="search" className="mt-1 size-5 text-faint" />
        {content}
      </p>
      <p className="mt-1 pl-8 text-sm leading-6 text-muted">
        DocuLens only answers from your documents. Try other words, or check which documents are
        selected.
      </p>
      {passages.length > 0 && (
        <details className="mt-4 border-t border-line pt-4 text-sm">
          <summary className="cursor-pointer rounded font-medium">Closest passages I found</summary>
          <p className="mt-2 text-muted">These don’t answer your question.</p>
          <ul className="mt-2 space-y-2">
            {passages.map((citation) => (
              <li key={citation.position}>
                <button
                  type="button"
                  onClick={() => onOpenCitation(citation, true)}
                  className="w-full rounded-xl border border-line bg-surface px-4 py-3 text-left transition hover:border-brand-line hover:shadow-lift"
                >
                  <span className="font-medium">{sourceName(citation)}</span>
                  <span className="mt-1 line-clamp-2 font-serif text-base leading-6 text-muted">
                    {citation.quote}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function Failure({ retryAt, onRetry }: Pick<AnswerProps, 'retryAt' | 'onRetry'>) {
  return (
    <div
      className={`rounded-2xl border p-5 ${retryAt ? 'border-warn-line bg-warn-soft text-warn' : 'border-danger-line bg-danger-soft text-danger'}`}
    >
      <p className="font-medium">
        {retryAt ? 'The free AI quota for the day ran out.' : 'Something went wrong.'}
      </p>
      <p className="mt-1 text-sm">
        {retryAt ? (
          <>
            Answers resume on <LocalTime iso={retryAt} />. Until then, you can still read earlier
            answers and repeat questions that were answered before.
          </>
        ) : (
          'Your question was not answered.'
        )}
      </p>
      {onRetry && (
        <button type="button" onClick={onRetry} className={`${secondaryButton} mt-3 text-ink`}>
          Try again
        </button>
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
        className="flex cursor-help items-center gap-1.5 rounded-full bg-ok-soft px-2.5 py-1 text-xs font-medium text-ok"
      >
        <Icon name="check" className="size-3.5" />
        Verified quotes
      </button>
      <span
        id={id}
        role="tooltip"
        className="invisible absolute top-full left-0 z-10 mt-1 w-64 rounded-lg bg-ink px-3 py-2 text-xs leading-5 text-surface group-focus-within:visible group-hover:visible"
      >
        Every quote was looked up in your document and is really there. Open a source to judge for
        yourself what it means.
      </span>
    </span>
  );
}

/** An answer in Markdown. Its [1] markers become buttons that open the source. */
export function Answer(props: AnswerProps) {
  const { content, citations, status, streaming, retryAt, onOpenCitation, onRetry } = props;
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
      return <CitationChip citation={citation} onOpen={() => onOpenCitation(citation)} />;
    },
  };

  return (
    <>
      {content && (
        <div
          data-streaming={streaming || undefined}
          className="space-y-3 leading-7 break-words data-streaming:[&>:last-child]:after:ml-0.5 data-streaming:[&>:last-child]:after:inline-block data-streaming:[&>:last-child]:after:h-[1.1em] data-streaming:[&>:last-child]:after:w-0.5 data-streaming:[&>:last-child]:after:animate-caret data-streaming:[&>:last-child]:after:bg-brand data-streaming:[&>:last-child]:after:align-text-bottom data-streaming:[&>:last-child]:after:content-[''] [&_ol]:list-decimal [&_ol]:pl-6 [&_ul]:list-disc [&_ul]:pl-6"
        >
          {/* Raw HTML is never rendered, and an image could send data to whoever hosts it. */}
          <Markdown components={components} disallowedElements={['img']}>
            {linked}
          </Markdown>
        </div>
      )}
      {status === 'answered' && citations.some((citation) => !isDeleted(citation)) && (
        <VerifiedLabel />
      )}
      {status === 'interrupted' && (
        <p className="mt-2 text-sm text-faint">This answer was stopped before it was done.</p>
      )}
      {status === 'error' && (
        <div className={content && 'mt-3'}>
          <Failure retryAt={retryAt} onRetry={onRetry} />
        </div>
      )}
    </>
  );
}
