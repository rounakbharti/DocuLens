'use client';

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';

const VISIBLE_MS = 6_000;

interface Toast {
  id: number;
  message: string;
  failed: boolean;
}

/** Problems stay until they are dismissed. */
type ShowToast = (message: string, options?: { failed?: boolean }) => void;

const ToastContext = createContext<ShowToast>(() => {});

/** Shows a short message that doesn't get in the way, and reads it to screen readers. */
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(0);

  const dismiss = (id: number) => setToasts((all) => all.filter((toast) => toast.id !== id));
  const show = useCallback<ShowToast>((message, { failed = false } = {}) => {
    const id = nextId.current++;
    setToasts((all) => [...all, { id, message, failed }]);
    if (!failed) setTimeout(() => dismiss(id), VISIBLE_MS);
  }, []);

  return (
    <ToastContext value={show}>
      {children}
      {/* Always there, because screen readers only notice changes to an element they know. */}
      <div
        role="status"
        className="pointer-events-none fixed inset-x-4 top-16 z-20 space-y-2 sm:right-4 sm:left-auto sm:w-80"
      >
        {toasts.map(({ id, message, failed }) => (
          <div
            key={id}
            className={`pointer-events-auto flex items-start gap-3 rounded-lg border bg-white py-2.5 pr-2 pl-4 text-sm shadow-lg ${failed ? 'border-red-200 text-red-800' : 'border-stone-200'}`}
          >
            <p className="min-w-0 flex-1 py-0.5 break-words">{message}</p>
            <button
              type="button"
              onClick={() => dismiss(id)}
              aria-label="Dismiss message"
              className="flex size-6 shrink-0 items-center justify-center rounded text-stone-600 hover:bg-stone-100 hover:text-stone-900"
            >
              <svg viewBox="0 0 16 16" aria-hidden="true" className="size-3.5 stroke-current">
                <path d="m3 3 10 10M13 3 3 13" strokeWidth="1.75" strokeLinecap="round" />
              </svg>
            </button>
          </div>
        ))}
      </div>
    </ToastContext>
  );
}
