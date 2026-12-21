'use client';

import { useEffect, useId, useRef, type ReactNode } from 'react';

interface DialogProps {
  title: string;
  children: ReactNode;
  /** The buttons, most important first. */
  actions: ReactNode;
  /** Called when the dialog is dismissed with the Escape key. */
  onClose: () => void;
}

/** A modal that is open for as long as it is rendered. */
export function Dialog({ title, children, actions, onClose }: DialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<Element>(null);
  const titleId = useId();

  useEffect(() => {
    opener.current ??= document.activeElement;
    if (!dialog.current?.open) dialog.current?.showModal();
    return () => {
      if (opener.current instanceof HTMLElement) opener.current.focus();
    };
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onClose={onClose}
      className="m-auto w-full max-w-md rounded-xl p-6 text-stone-900 shadow-xl backdrop:bg-stone-900/40 max-sm:max-w-[calc(100vw-2rem)]"
    >
      <h2 id={titleId} className="text-lg font-semibold tracking-tight break-words">
        {title}
      </h2>
      <div className="mt-2 text-sm leading-6 break-words text-stone-600">{children}</div>
      <div className="mt-6 flex flex-wrap gap-3">{actions}</div>
    </dialog>
  );
}
