'use client';

import { primaryButton } from '@/components/button';

export default function ErrorPage() {
  return (
    <main className="mx-auto max-w-5xl px-6 py-24">
      <h1 className="text-2xl font-semibold tracking-tight">Something went wrong</h1>
      <p className="mt-3 text-stone-600">DocuLens could not load this page.</p>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className={`${primaryButton} mt-6`}
      >
        Try again
      </button>
    </main>
  );
}
