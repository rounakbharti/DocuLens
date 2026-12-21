import type { DocumentSummary } from '@doculens/shared';
import { useState } from 'react';
import { dangerButton, secondaryButton } from '@/components/button';
import { Dialog } from '@/components/dialog';
import { apiRequest, errorMessage } from '@/lib/api';

interface DeleteDialogProps {
  document: DocumentSummary;
  onDeleted: () => Promise<void>;
  onCancel: () => void;
}

export function DeleteDialog({ document, onDeleted, onCancel }: DeleteDialogProps) {
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState('');
  const [deleteConversations, setDeleteConversations] = useState(false);

  async function confirmDelete() {
    setPending(true);
    setFailure('');
    try {
      await apiRequest('DELETE', `/documents/${document.id}`, { deleteConversations });
      await onDeleted();
    } catch (err) {
      setFailure(errorMessage(err));
      setPending(false);
    }
  }

  return (
    <Dialog
      title={`Delete “${document.title}”?`}
      onClose={onCancel}
      actions={
        <>
          <button type="button" onClick={confirmDelete} disabled={pending} className={dangerButton}>
            {pending ? 'Deleting…' : 'Delete permanently'}
          </button>
          <button type="button" onClick={onCancel} disabled={pending} className={secondaryButton}>
            Cancel
          </button>
        </>
      }
    >
      <p>
        This removes the file, all its versions and everything DocuLens made from them, including
        the quotes shown as sources. It can’t be undone.
      </p>
      <label className="mt-4 flex items-start gap-3 rounded-lg border border-stone-200 p-3">
        <input
          type="checkbox"
          checked={deleteConversations}
          onChange={(event) => setDeleteConversations(event.target.checked)}
          className="mt-1 size-4 shrink-0 accent-stone-900"
        />
        <span>
          <span className="font-medium text-stone-900">
            Also delete conversations that used this document
          </span>
          <span className="block">
            Otherwise the answers stay, and what they say about the document stays with them.
          </span>
        </span>
      </label>
      {failure && (
        <p role="alert" className="mt-3 text-red-700">
          {failure}
        </p>
      )}
    </Dialog>
  );
}
