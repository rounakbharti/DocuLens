'use client';

import { useEffect, useId, useRef, type MouseEvent, type ReactNode } from 'react';

interface DialogProps {
  title: string;
  children: ReactNode;
  /** The buttons, most important first. */
  actions?: ReactNode;
  /** Called when the dialog is dismissed with the Escape key. */
  onClose: () => void;
  /** Fills one side of the window, for longer content. */
  side?: keyof typeof sides;
}

const center = 'm-auto max-w-md animate-rise rounded-2xl max-sm:max-w-[calc(100vw-2rem)]';
const sides = {
  left: 'animate-appear border-r border-line mr-auto ml-0 h-dvh max-h-none max-w-xs max-sm:max-w-[85vw]',
  right:
    'animate-appear border-l border-line mr-0 ml-auto h-dvh max-h-none max-w-lg max-sm:max-w-none',
};

/** A click next to the dialog counts as one on the dialog, but is outside of its box. */
function closeFromOutside({
  target,
  currentTarget,
  clientX,
  clientY,
}: MouseEvent<HTMLDialogElement>) {
  if (target !== currentTarget) return;
  const { left, right, top, bottom } = currentTarget.getBoundingClientRect();
  if (clientX < left || clientX > right || clientY < top || clientY > bottom) currentTarget.close();
}

/** A modal that is open for as long as it is rendered. */
export function Dialog({ title, children, actions, onClose, side }: DialogProps) {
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
      onClick={side && closeFromOutside}
      className={`w-full p-6 text-ink shadow-float bg-surface backdrop:bg-black/40 backdrop:backdrop-blur-[2px] ${side ? sides[side] : center}`}
    >
      <h2 id={titleId} className="font-serif text-2xl font-medium tracking-tight break-words">
        {title}
      </h2>
      <div className="mt-2 text-sm leading-6 break-words text-muted">{children}</div>
      {actions && <div className="mt-6 flex flex-wrap gap-3">{actions}</div>}
    </dialog>
  );
}
