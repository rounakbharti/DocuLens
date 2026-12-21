import type { Metadata } from 'next';
import { DocumentLibrary } from '@/components/documents/document-library';
import { getDocuments } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Documents · DocuLens' };

export default async function DocumentsPage() {
  const documents = await getDocuments();

  return (
    <>
      <h1 className="mb-6 text-2xl font-semibold tracking-tight">Documents</h1>
      <DocumentLibrary initial={documents} />
    </>
  );
}
