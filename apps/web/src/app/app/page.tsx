import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Documents · DocuLens' };

export default function DocumentsPage() {
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Documents</h1>
      <p className="mt-8 rounded-lg border border-dashed border-stone-300 px-6 py-16 text-center text-stone-600">
        You have no documents yet.
      </p>
    </>
  );
}
