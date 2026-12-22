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
        <li key={id} className="rounded-lg border border-line bg-surface px-4 py-3 text-sm">
          <div className="flex items-center gap-4">
            <span className="min-w-0 flex-1 truncate font-medium">{file.name}</span>
            {state.step === 'waiting' && <span className="text-faint">Waiting</span>}
            {state.step === 'sending' && (
              <span className="text-faint tabular-nums">
                {state.percent < 100 ? `${state.percent}%` : 'Checking…'}
              </span>
            )}
            {state.step === 'failed' && (
              <button
                type="button"
                onClick={() => onDismiss(id)}
                aria-label={`Dismiss ${file.name}`}
                className="text-muted underline underline-offset-4 hover:text-ink"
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
              className="mt-2 block h-1 w-full appearance-none overflow-hidden rounded-full [&::-moz-progress-bar]:bg-brand [&::-webkit-progress-bar]:bg-line [&::-webkit-progress-value]:bg-brand"
            />
          )}
          {state.step === 'failed' && (
            <p role="alert" className="mt-1 text-danger">
              {state.message}
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}
