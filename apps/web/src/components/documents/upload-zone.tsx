'use client';

import { FILE_TYPES, MAX_FILE_BYTES } from '@doculens/shared';
import { useState, type DragEvent } from 'react';
import { formatBytes } from '@/lib/format';
import { useHydrated } from '@/lib/use-hydrated';

export const acceptedTypes = Object.keys(FILE_TYPES)
  .map((extension) => `.${extension}`)
  .join(',');

export function UploadZone({ onFiles }: { onFiles: (files: File[]) => void }) {
  const [dragging, setDragging] = useState(false);
  // A file chosen before React takes over would be ignored without a word.
  const ready = useHydrated();

  function handleDrop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    onFiles([...event.dataTransfer.files]);
  }

  return (
    <label
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
      className={`block cursor-pointer rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors focus-within:border-stone-900 hover:border-stone-500 ${dragging ? 'border-stone-900 bg-stone-100' : 'border-stone-300 bg-white'}`}
    >
      <input
        type="file"
        multiple
        disabled={!ready}
        accept={acceptedTypes}
        className="sr-only"
        onChange={(event) => {
          onFiles([...(event.target.files ?? [])]);
          // Lets the same file be picked again.
          event.target.value = '';
        }}
      />
      <span className="font-medium">
        <span className="underline underline-offset-4">Choose files</span> or drop them here
      </span>
      <span className="mt-1 block text-sm text-stone-500">
        PDF, DOCX, TXT or MD, up to {formatBytes(MAX_FILE_BYTES)} each
      </span>
    </label>
  );
}
