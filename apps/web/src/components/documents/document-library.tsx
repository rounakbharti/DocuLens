'use client';

import type { DocumentSummary } from '@doculens/shared';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useRef, useState } from 'react';
import { useToast } from '@/components/toasts';
import { apiRequest, errorMessage } from '@/lib/api';
import { ConflictDialog } from './conflict-dialog';
import { DeleteDialog } from './delete-dialog';
import { DetailsDialog } from './details-dialog';
import { DocumentCard } from './document-card';
import { UploadList } from './upload-list';
import { acceptedTypes, UploadZone } from './upload-zone';
import { useDocuments } from './use-documents';
import { useUploads } from './use-uploads';

/** Sheets with a lens on them that has nothing to look at yet. */
function EmptyPicture() {
  return (
    <svg viewBox="0 0 160 120" aria-hidden="true" className="mx-auto w-44 fill-surface">
      <g className="stroke-line-strong" strokeWidth="2">
        <rect x="34" y="22" width="62" height="80" rx="6" transform="rotate(-9 65 62)" />
        <rect x="52" y="16" width="62" height="80" rx="6" transform="rotate(5 83 56)" />
        <path
          d="M66 34h36M65 44h36M64 54h22"
          strokeWidth="4"
          strokeLinecap="round"
          className="stroke-line"
        />
      </g>
      <circle cx="104" cy="74" r="25" strokeWidth="5" className="fill-brand-soft stroke-brand" />
      <path d="m122 92 16 16" strokeWidth="7" strokeLinecap="round" className="stroke-brand" />
      <path d="M92 74h24" stroke="#ffe27a" strokeWidth="6" strokeLinecap="round" />
    </svg>
  );
}

export function DocumentLibrary({ initial }: { initial: DocumentSummary[] }) {
  const toast = useToast();
  const [deleting, setDeleting] = useState<DocumentSummary>();
  const router = useRouter();
  // The search links to a document this way.
  const linkedId = useSearchParams().get('open') ?? undefined;
  const [clickedId, setClickedId] = useState<string>();
  const openId = clickedId ?? linkedId;
  const versionInput = useRef<HTMLInputElement>(null);
  const versionOf = useRef<string>(undefined);

  const announceResult = useCallback(
    ({ title, latestVersion: { status, versionNo } }: DocumentSummary) => {
      const name = versionNo > 1 ? `${title}, version ${versionNo},` : title;
      if (status === 'ready') toast(`${name} is ready for questions.`);
      else toast(`${name} could not be read.`, { failed: true });
    },
    [toast],
  );
  const { documents, refresh } = useDocuments(initial, announceResult);
  async function announceChange(message: string) {
    try {
      await refresh();
      toast(message);
    } catch {
      toast(`${message} Reload the page to see the change.`);
    }
  }
  const { uploads, add, dismiss } = useUploads((file) =>
    announceChange(`${file.name} was uploaded.`),
  );

  async function retry({ id, title, latestVersion }: DocumentSummary) {
    await apiRequest('POST', `/documents/${id}/versions/${latestVersion.id}/retry`);
    await announceChange(`${title} will be read again.`);
  }

  const open = documents.find((document) => document.id === openId);
  const undecided = uploads.find((upload) => upload.state.step === 'conflict');

  return (
    <>
      <UploadZone onFiles={add} />
      <UploadList
        uploads={uploads.filter((upload) => upload.state.step !== 'conflict')}
        onDismiss={dismiss}
      />

      {documents.length === 0 ? (
        <div className="mx-auto max-w-md animate-rise py-14 text-center">
          <EmptyPicture />
          <h2 className="mt-6 font-serif text-2xl font-medium tracking-tight">Nothing here yet</h2>
          <p className="mt-2 leading-7 text-muted">
            Add your first document, such as a contract, a report or your notes. Once it is ready,
            you can ask questions about it.
          </p>
        </div>
      ) : (
        <ul aria-label="Your documents" className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {documents.map((document) => (
            <DocumentCard
              key={document.id}
              document={document}
              onOpen={() => setClickedId(document.id)}
              onRetry={() =>
                void retry(document).catch((err) => toast(errorMessage(err), { failed: true }))
              }
              onNewVersion={() => {
                versionOf.current = document.id;
                versionInput.current?.click();
              }}
              onDelete={() => setDeleting(document)}
            />
          ))}
        </ul>
      )}

      <input
        ref={versionInput}
        type="file"
        accept={acceptedTypes}
        hidden
        aria-label="New version"
        onChange={(event) => {
          add([...(event.target.files ?? [])], { documentId: versionOf.current });
          event.target.value = '';
        }}
      />

      {undecided?.state.step === 'conflict' && (
        <ConflictDialog
          key={undecided.id}
          filename={undecided.file.name}
          conflict={undecided.state.conflict}
          onRetry={(options) => {
            dismiss(undecided.id);
            add([undecided.file], options);
          }}
          onCancel={() => dismiss(undecided.id)}
        />
      )}
      {open && !undecided && (
        <DetailsDialog
          key={open.id}
          document={open}
          onRetry={() => retry(open)}
          onClose={() => {
            setClickedId(undefined);
            if (linkedId) router.replace('/app', { scroll: false });
          }}
        />
      )}
      {deleting && !undecided && (
        <DeleteDialog
          document={deleting}
          onDeleted={async () => {
            const { title } = deleting;
            await announceChange(`${title} was deleted.`);
            setDeleting(undefined);
          }}
          onCancel={() => setDeleting(undefined)}
        />
      )}
    </>
  );
}
