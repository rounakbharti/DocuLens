import { primaryButton, secondaryButton } from '@/components/button';
import { Dialog } from '@/components/dialog';
import type { UploadOptions } from '@/lib/api';
import type { Conflict } from './use-uploads';

interface ConflictDialogProps {
  filename: string;
  conflict: Conflict;
  onRetry: (options: UploadOptions) => void;
  onCancel: () => void;
}

/** Asks what to do with an upload that resembles an existing document. */
export function ConflictDialog({ filename, conflict, onRetry, onCancel }: ConflictDialogProps) {
  if (conflict.kind === 'duplicate') {
    return (
      <Dialog
        title="You already have this file"
        onClose={onCancel}
        actions={
          <button type="button" onClick={onCancel} className={primaryButton}>
            OK
          </button>
        }
      >
        <p>{conflict.message} Nothing was added.</p>
      </Dialog>
    );
  }

  return (
    <Dialog
      title="Is this a new version?"
      onClose={onCancel}
      actions={
        <>
          <button
            type="button"
            onClick={() => onRetry({ documentId: conflict.documentId })}
            className={primaryButton}
          >
            Add as new version
          </button>
          <button
            type="button"
            onClick={() => onRetry({ asNew: true })}
            className={secondaryButton}
          >
            Keep both
          </button>
          <button type="button" onClick={onCancel} className={secondaryButton}>
            Cancel
          </button>
        </>
      }
    >
      <p>{conflict.message}</p>
      <p className="mt-2">
        If “{filename}” replaces it, add it as a new version, and answers will come from the new one
        only. Otherwise keep both as separate documents.
      </p>
    </Dialog>
  );
}
