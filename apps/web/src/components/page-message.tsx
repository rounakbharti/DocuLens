import type { ReactNode } from 'react';

interface PageMessageProps {
  title: string;
  text: string;
  /** What to do about it. */
  children: ReactNode;
}

/** Stands in for a page that can't be shown. */
export function PageMessage({ title, text, children }: PageMessageProps) {
  return (
    <main id="content" className="mx-auto w-full max-w-5xl flex-1 px-4 py-24 sm:px-6">
      <h1 className="font-serif text-4xl font-medium tracking-tight">{title}</h1>
      <p className="mt-3 text-muted">{text}</p>
      <div className="mt-6">{children}</div>
    </main>
  );
}
