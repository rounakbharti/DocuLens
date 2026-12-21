'use client';

import type { DocumentSummary } from '@doculens/shared';
import { useRef, useState } from 'react';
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
  const [announcement, setAnnouncement] = useState('');
  const [deleting, setDeleting] = useState<DocumentSummary>();
  const [openId, setOpenId] = useState<string>();
  const versionInput = useRef<HTMLInputElement>(null);
  const versionOf = useRef<string>(undefined);

  const { documents, refresh } = useDocuments(initial);
  async function announceChange(message: string) {
    try {
      await refresh();
      setAnnouncement(message);
    } catch {
      setAnnouncement(`${message} Reload the page to see the change.`);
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
      <p role="status" className="mt-4 min-h-5 text-sm text-stone-600">
        {announcement}
      </p>

      {documents.length === 0 ? (
        <p className="py-12 text-center text-stone-600">
          Nothing here yet. Add your first document to get started.
        </p>
      ) : (
        <ul
          aria-label="Your documents"
          className="mt-2 divide-y divide-stone-200 rounded-xl border border-stone-200 bg-white"
        >
          {documents.map((document) => (
            <DocumentRow
              key={document.id}
              document={document}
              onOpen={() => setOpenId(document.id)}
              onRetry={() =>
                void retry(document).catch((err) => setAnnouncement(errorMessage(err)))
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
            await announceChange(`${deleting.title} was deleted.`);
            setDeleting(undefined);
          }}
          onCancel={() => setDeleting(undefined)}
        />
      )}
    </>
  );
}
