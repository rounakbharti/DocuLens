import { fileExtension, type DocumentSummary, type DocumentVersion } from '@doculens/shared';
import { LocalTime } from '@/components/local-time';
import { Menu } from '@/components/menu';
import { formatBytes, formatDate } from '@/lib/format';
import { useHydrated } from '@/lib/use-hydrated';

const statusStyles = {
  queued: 'bg-stone-100 text-stone-700',
  processing: 'bg-amber-100 text-amber-900',
  ready: 'bg-green-100 text-green-900',
  failed: 'bg-red-100 text-red-900',
};

function StatusBadge({ status, progress, waitingUntil }: DocumentVersion) {
  const text = {
    queued: waitingUntil ? 'Waiting for AI quota' : 'Queued',
    processing: `Processing ${progress}%`,
    ready: 'Ready',
    failed: 'Failed',
  }[status];
  return (
    <span
      className={`shrink-0 self-start rounded-full px-2.5 py-1 text-xs font-medium tabular-nums sm:self-auto ${statusStyles[status]}`}
    >
      {text}
    </span>
  );
}

interface DocumentRowProps {
  document: DocumentSummary;
  onOpen: () => void;
  onRetry: () => void;
  onNewVersion: () => void;
  onDelete: () => void;
}

export function DocumentRow({
  document,
  onOpen,
  onRetry,
  onNewVersion,
  onDelete,
}: DocumentRowProps) {
  // The server doesn't know the visitor's time zone, so the date only appears in the browser.
  const hydrated = useHydrated();
  const { latestVersion: version, activeVersion } = document;

  const details = [
    `Version ${version.versionNo}`,
    version.pageCount !== null &&
      `${version.pageCount} ${version.pageCount === 1 ? 'page' : 'pages'}`,
    formatBytes(version.sizeBytes),
    hydrated && formatDate(version.createdAt),
  ].filter(Boolean);

  return (
    <li className="flex items-center gap-3 px-4 py-4 sm:gap-4 sm:px-5">
      <span
        aria-hidden="true"
        className="flex h-11 w-9 shrink-0 items-center justify-center rounded border border-stone-300 bg-stone-50 text-[0.625rem] font-semibold text-stone-600 uppercase"
      >
        {fileExtension(version.filename)}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
        <div className="min-w-0 sm:flex-1">
          <h2 className="truncate font-medium">
            <button
              type="button"
              onClick={onOpen}
              disabled={!hydrated}
              className="max-w-full truncate underline-offset-4 hover:underline"
            >
              {document.title}
            </button>
          </h2>
          <p className="mt-0.5 text-sm text-stone-500">{details.join(' · ')}</p>
          {version.status === 'failed' && version.error && (
            <p className="mt-1 text-sm text-red-700">{version.error}</p>
          )}
          {version.waitingUntil && (
            <p className="mt-1 text-sm text-stone-600">
              The free AI quota ran out. Goes on by itself on{' '}
              <LocalTime iso={version.waitingUntil} />.
            </p>
          )}
          {activeVersion && activeVersion.id !== version.id && (
            <p className="mt-1 text-sm text-stone-600">
              Answers still use version {activeVersion.versionNo}.
            </p>
          )}
        </div>
        <StatusBadge {...version} />
      </div>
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
    </li>
  );
}
