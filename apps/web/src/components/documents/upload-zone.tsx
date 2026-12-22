'use client';

import { FILE_TYPES, MAX_FILE_BYTES } from '@doculens/shared';
import { useState, type DragEvent } from 'react';
import { Icon } from '@/components/icons';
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
      data-dragging={dragging || undefined}
      className="group flex cursor-pointer flex-col items-center gap-4 rounded-2xl border-2 border-dashed border-line-strong bg-surface px-6 py-9 text-center transition focus-within:border-brand hover:border-brand hover:bg-brand-soft/40 data-dragging:scale-[1.01] data-dragging:border-solid data-dragging:border-brand data-dragging:bg-brand-soft data-dragging:shadow-lift sm:flex-row sm:text-left"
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
      <span
        aria-hidden="true"
        className="flex size-14 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand-ink transition duration-300 group-hover:-translate-y-0.5 group-data-dragging:scale-125 group-data-dragging:bg-brand group-data-dragging:text-on-brand"
      >
        <Icon name="upload" className="size-6" />
      </span>
      <span>
        <span className="text-lg font-medium">
          <span className="text-brand-ink underline underline-offset-4">Choose files</span> or drop
          them here
        </span>
        <span className="mt-1 block text-sm text-faint">
          PDF, DOCX, TXT or MD, up to {formatBytes(MAX_FILE_BYTES)} each
        </span>
      </span>
    </label>
  );
}
