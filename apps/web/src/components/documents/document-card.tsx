import { fileExtension, type DocumentSummary, type DocumentVersion } from '@doculens/shared';
import { Icon } from '@/components/icons';
import { LocalTime } from '@/components/local-time';
import { Menu } from '@/components/menu';
import { formatBytes, formatDate } from '@/lib/format';
import { useHydrated } from '@/lib/use-hydrated';
import { FileIcon } from './file-icon';

const statusStyles = {
  queued: 'bg-hover text-muted',
  processing: 'bg-brand-soft text-brand-ink',
  ready: 'bg-ok-soft text-ok',
  failed: 'bg-danger-soft text-danger',
};

const RING_LENGTH = 2 * Math.PI * 6;

/** Fills up as the processing goes on. */
function ProgressRing({ progress }: { progress: number }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className="size-3.5 -rotate-90 fill-none">
      <circle cx="8" cy="8" r="6" strokeWidth="2.5" className="stroke-brand-line" />
      <circle
        cx="8"
        cy="8"
        r="6"
        strokeWidth="2.5"
        strokeDasharray={RING_LENGTH}
        strokeDashoffset={RING_LENGTH * (1 - progress / 100)}
        className="stroke-current transition-[stroke-dashoffset] duration-700"
      />
    </svg>
  );
}

function StatusBadge({ status, progress, waitingUntil }: DocumentVersion) {
  const text = {
    queued: waitingUntil ? 'Waiting for AI quota' : 'Queued',
    processing: `Processing ${progress}%`,
    ready: 'Ready',
    failed: 'Failed',
  }[status];
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium tabular-nums ${statusStyles[status]}`}
    >
      {status === 'processing' && <ProgressRing progress={progress} />}
      {status === 'ready' && <Icon name="check" className="size-3" />}
      {text}
    </span>
  );
}

interface DocumentCardProps {
  document: DocumentSummary;
  onOpen: () => void;
  onRetry: () => void;
  onNewVersion: () => void;
  onDelete: () => void;
}

export function DocumentCard({
  document,
  onOpen,
  onRetry,
  onNewVersion,
  onDelete,
}: DocumentCardProps) {
  // The server doesn't know the visitor's time zone, so the date only appears in the browser.
  const hydrated = useHydrated();
  const { latestVersion: version, activeVersion } = document;

  const details = [
    `Version ${version.versionNo}`,
    version.pageCount !== null &&
      `${version.pageCount} ${version.pageCount === 1 ? 'page' : 'pages'}`,
    formatBytes(version.sizeBytes),
  ].filter(Boolean);

  return (
    <li className="group relative flex animate-rise flex-col rounded-2xl border border-line bg-surface p-5 shadow-card transition hover:border-brand-line hover:shadow-lift">
      <div className="flex items-start justify-between">
        <FileIcon extension={fileExtension(version.filename)} />
        {/* Above the button of the title, which covers the card. */}
        <div className="relative z-1 -mt-1 -mr-2 focus-within:z-10">
          <Menu
            label={`Actions for ${document.title}`}
            items={[
              { label: 'Details', onSelect: onOpen },
              ...(version.status === 'failed' ? [{ label: 'Try again', onSelect: onRetry }] : []),
              {
                label: 'Open original',
                href: `/api/documents/${document.id}/versions/${version.id}/file`,
              },
              { label: 'Upload new version', onSelect: onNewVersion },
              { label: 'Delete', onSelect: onDelete, danger: true },
            ]}
          />
        </div>
      </div>
      <h2 className="mt-4 font-semibold">
        <button
          type="button"
          onClick={onOpen}
          disabled={!hydrated}
          title={document.title}
          className="line-clamp-2 text-left break-words after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-brand-ink"
        >
          {document.title}
        </button>
      </h2>
      <p className="mt-1 text-sm text-faint">{details.join(' · ')}</p>
      <p className="mb-4 min-h-5 text-sm text-faint">{hydrated && formatDate(version.createdAt)}</p>
      <div className="mt-auto">
        <StatusBadge {...version} />
        {version.status === 'failed' && version.error && (
          <p className="mt-2 text-sm text-danger">{version.error}</p>
        )}
        {version.waitingUntil && (
          <p className="mt-2 text-sm text-muted">
            The free AI quota ran out. Goes on by itself on <LocalTime iso={version.waitingUntil} />
            .
          </p>
        )}
        {activeVersion && activeVersion.id !== version.id && (
          <p className="mt-2 text-sm text-muted">
            Answers still use version {activeVersion.versionNo}.
          </p>
        )}
      </div>
    </li>
  );
}
