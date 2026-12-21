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

  async function confirmDelete() {
    setPending(true);
    setFailure('');
    try {
      await apiRequest('DELETE', `/documents/${document.id}`);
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
        quotes in past answers. It can’t be undone.
      </p>
      {failure && (
        <p role="alert" className="mt-3 text-red-700">
          {failure}
        </p>
      )}
    </Dialog>
  );
}
