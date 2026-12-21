import { DocumentDetail, type DocumentSummary } from '@doculens/shared';
import { useEffect, useState, type ReactNode } from 'react';
import { primaryButton, secondaryButton } from '@/components/button';
import { Dialog } from '@/components/dialog';
import { apiRequest, errorMessage } from '@/lib/api';
import { formatBytes, formatDate } from '@/lib/format';

interface DetailsDialogProps {
  /** From the list, which is kept up to date while the document is being processed. */
  document: DocumentSummary;
  onRetry: () => Promise<void>;
  onClose: () => void;
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-stone-500">{label}</dt>
      <dd className="font-medium text-stone-900">{children}</dd>
    </div>
  );
}

const statusText = {
  queued: 'Waiting to be read',
  processing: 'Being read',
  ready: 'Ready',
  failed: 'Could not be read',
};

export function DetailsDialog({ document, onRetry, onClose }: DetailsDialogProps) {
  const [detail, setDetail] = useState<DocumentDetail>();
  const [failure, setFailure] = useState('');
  const [retrying, setRetrying] = useState(false);
  const { id, latestVersion: latest, activeVersion: active } = document;

  useEffect(() => {
    let current = true;
    apiRequest('GET', `/documents/${id}`)
      .then((body) => {
        if (!current) return;
        setDetail(DocumentDetail.parse(body));
        setFailure('');
      })
      .catch((err: unknown) => {
        if (current) setFailure(errorMessage(err));
      });
    return () => {
      current = false;
    };
    // Loads again when a version arrives or finishes, but not for every step of its progress.
  }, [id, latest.id, latest.status, active?.id]);

  async function retry() {
    setRetrying(true);
    setFailure('');
    try {
      await onRetry();
    } catch (err) {
      setFailure(errorMessage(err));
    }
    setRetrying(false);
  }

  return (
    <Dialog
      title={document.title}
      side
      onClose={onClose}
      actions={
        <>
          {latest.status === 'failed' && (
            <button type="button" onClick={retry} disabled={retrying} className={primaryButton}>
              {retrying ? 'Retrying…' : 'Try again'}
            </button>
          )}
          <button type="button" onClick={onClose} className={secondaryButton}>
            Close
          </button>
        </>
      }
    >
      {latest.status === 'failed' && latest.error && (
        <p className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-red-800">{latest.error}</p>
      )}
      {failure && (
        <p role="alert" className="mb-4 text-red-700">
          {failure}
        </p>
      )}

      <dl className="grid grid-cols-2 gap-4">
        <Fact label="Status">
          {statusText[latest.status]}
          {latest.status === 'processing' && ` (${latest.progress}%)`}
        </Fact>
        <Fact label="Used for answers">{active ? `Version ${active.versionNo}` : 'Not yet'}</Fact>
        {active && active.pageCount !== null && <Fact label="Pages">{active.pageCount}</Fact>}
        {active && detail && <Fact label="Passages">{detail.chunkCount}</Fact>}
      </dl>

      {detail?.summary && (
        <section className="mt-6">
          <h3 className="font-semibold text-stone-900">Summary</h3>
          <p className="mt-1">{detail.summary}</p>
          <ul aria-label="Topics" className="mt-3 flex flex-wrap gap-2">
            {detail.keyTopics.map((topic) => (
              <li key={topic} className="rounded-full bg-stone-100 px-3 py-0.5 text-stone-700">
                {topic}
              </li>
            ))}
          </ul>
        </section>
      )}

      {detail && detail.notes.length > 0 && (
        <section className="mt-6">
          <h3 className="font-semibold text-stone-900">Good to know</h3>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            {detail.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </section>
      )}

      {detail && (
        <section className="mt-6">
          <h3 className="font-semibold text-stone-900">Versions</h3>
          <ul className="mt-1 divide-y divide-stone-200">
            {detail.versions.map((version) => (
              <li key={version.id} className="py-2">
                <a
                  href={`/api/documents/${id}/versions/${version.id}/file`}
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium text-stone-900 underline underline-offset-4"
                >
                  Version {version.versionNo}
                </a>
                <span className="block text-stone-500">
                  {version.filename} · {formatBytes(version.sizeBytes)} ·{' '}
                  {formatDate(version.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Dialog>
  );
}
