import type { Metadata } from 'next';
import { DocumentLibrary } from '@/components/documents/document-library';
import { getDocuments } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Documents' };

export default async function DocumentsPage() {
  const documents = await getDocuments();

  return (
    <main id="content" className="flex-1 overflow-y-auto">
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
        <h1 className="mb-6 font-serif text-4xl font-medium tracking-tight">Documents</h1>
        <DocumentLibrary initial={documents} />
      </div>
    </main>
  );
}
