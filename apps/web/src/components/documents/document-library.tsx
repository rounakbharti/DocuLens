'use client';

import type { DocumentSummary } from '@doculens/shared';
import { useCallback, useRef, useState } from 'react';
import { useToast } from '@/components/toasts';
import { apiRequest, errorMessage } from '@/lib/api';
import { ConflictDialog } from './conflict-dialog';
import { DeleteDialog } from './delete-dialog';
import { DetailsDialog } from './details-dialog';
import { DocumentRow } from './document-row';
import { UploadList } from './upload-list';
import { acceptedTypes, UploadZone } from './upload-zone';
import { useDocuments } from './use-documents';
import { useUploads } from './use-uploads';

export function DocumentLibrary({ initial }: { initial: DocumentSummary[] }) {
  const toast = useToast();
  const [deleting, setDeleting] = useState<DocumentSummary>();
  const [openId, setOpenId] = useState<string>();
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
        <div className="mx-auto max-w-md py-14 text-center">
          <svg
            viewBox="0 0 48 48"
            aria-hidden="true"
            className="mx-auto size-12 fill-none stroke-stone-400"
          >
            <path d="M12 6h16l8 8v28H12z" strokeWidth="2" strokeLinejoin="round" />
            <path d="M28 6v8h8M18 24h12M18 30h12M18 36h7" strokeWidth="2" strokeLinecap="round" />
          </svg>
          <h2 className="mt-4 font-semibold">Nothing here yet</h2>
          <p className="mt-1 text-sm leading-6 text-stone-600">
            Add your first document, such as a contract, a report or your notes. Once it is ready,
            you can ask questions about it.
          </p>
        </div>
      ) : (
        <ul
          aria-label="Your documents"
          className="mt-6 divide-y divide-stone-200 rounded-xl border border-stone-200 bg-white"
        >
          {documents.map((document) => (
            <DocumentRow
              key={document.id}
              document={document}
              onOpen={() => setOpenId(document.id)}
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
          onClose={() => setOpenId(undefined)}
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
