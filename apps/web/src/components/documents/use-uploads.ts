import { fileExtension, MAX_FILE_BYTES } from '@doculens/shared';
import { useRef, useState } from 'react';
import { ApiRequestError, errorMessage, uploadFile, type UploadOptions } from '@/lib/api';
import { formatBytes } from '@/lib/format';

export interface Conflict {
  kind: 'duplicate' | 'possible_new_version';
  message: string;
  documentId: string | undefined;
}

export interface Upload {
  id: number;
  file: File;
  state:
    | { step: 'waiting' }
    | { step: 'sending'; percent: number }
    | { step: 'conflict'; conflict: Conflict }
    | { step: 'failed'; message: string };
}

/** Catches what would certainly be refused, without sending the file first. */
function problemWith(file: File): string | undefined {
  if (!fileExtension(file.name)) return 'Upload a PDF, DOCX, TXT or MD file.';
  if (file.size === 0) return 'This file is empty.';
  if (file.size > MAX_FILE_BYTES) return `Files can be up to ${formatBytes(MAX_FILE_BYTES)}.`;
  return undefined;
}

/** Sends files one after another. Finished uploads disappear, the rest wait for the user. */
export function useUploads(onUploaded: (file: File) => Promise<void>) {
  const [uploads, setUploads] = useState<Upload[]>([]);
  const nextId = useRef(0);
  const queue = useRef(Promise.resolve());

  const dismiss = (id: number) => setUploads((all) => all.filter((upload) => upload.id !== id));
  const setState = (id: number, state: Upload['state']) =>
    setUploads((all) => all.map((upload) => (upload.id === id ? { ...upload, state } : upload)));

  async function send(id: number, file: File, options: UploadOptions) {
    setState(id, { step: 'sending', percent: 0 });
    try {
      await uploadFile(file, options, (percent) => setState(id, { step: 'sending', percent }));
    } catch (err) {
      const code = err instanceof ApiRequestError ? err.code : undefined;
      if (code === 'duplicate' || code === 'possible_new_version') {
        const { message, documentId } = err as ApiRequestError;
        setState(id, { step: 'conflict', conflict: { kind: code, message, documentId } });
      } else {
        setState(id, { step: 'failed', message: errorMessage(err) });
      }
      return;
    }
    await onUploaded(file);
    dismiss(id);
  }

  function add(files: Iterable<File>, options: UploadOptions = {}) {
    for (const file of files) {
      const id = nextId.current++;
      const problem = problemWith(file);
      const state: Upload['state'] = problem
        ? { step: 'failed', message: problem }
        : { step: 'waiting' };
      setUploads((all) => [...all, { id, file, state }]);
      if (!problem) queue.current = queue.current.then(() => send(id, file, options));
    }
  }

  return { uploads, add, dismiss };
}
