import type { Upload } from './use-uploads';

interface UploadListProps {
  uploads: Upload[];
  onDismiss: (id: number) => void;
}

export function UploadList({ uploads, onDismiss }: UploadListProps) {
  if (uploads.length === 0) return null;

  return (
    <ul aria-label="Uploads" className="mt-4 space-y-2">
      {uploads.map(({ id, file, state }) => (
        <li key={id} className="rounded-lg border border-stone-200 bg-white px-4 py-3 text-sm">
          <div className="flex items-center gap-4">
            <span className="min-w-0 flex-1 truncate font-medium">{file.name}</span>
            {state.step === 'waiting' && <span className="text-stone-500">Waiting</span>}
            {state.step === 'sending' && (
              <span className="text-stone-500 tabular-nums">
                {state.percent < 100 ? `${state.percent}%` : 'Checking…'}
              </span>
            )}
            {state.step === 'failed' && (
              <button
                type="button"
                onClick={() => onDismiss(id)}
                aria-label={`Dismiss ${file.name}`}
                className="text-stone-600 underline underline-offset-4 hover:text-stone-900"
              >
                Dismiss
              </button>
            )}
          </div>
          {state.step === 'sending' && (
            <progress
              value={state.percent}
              max={100}
              aria-label={`Uploading ${file.name}`}
              className="mt-2 block h-1 w-full appearance-none overflow-hidden rounded-full [&::-moz-progress-bar]:bg-stone-900 [&::-webkit-progress-bar]:bg-stone-200 [&::-webkit-progress-value]:bg-stone-900"
            />
          )}
          {state.step === 'failed' && (
            <p role="alert" className="mt-1 text-red-700">
              {state.message}
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}
