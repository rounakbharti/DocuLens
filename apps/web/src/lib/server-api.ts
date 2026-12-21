import 'server-only';
import { DocumentList, User, type DocumentSummary } from '@doculens/shared';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { apiUrl } from './api-url';

/** Calls the API as the visitor. Someone who is not logged in is sent to the login page. */
async function apiGet(path: string): Promise<unknown> {
  const res = await fetch(`${apiUrl()}${path}`, {
    headers: { cookie: (await cookies()).toString() },
    cache: 'no-store',
  });
  if (res.status === 401) redirect('/login');
  if (!res.ok) throw new Error(`GET ${path} failed with ${res.status}`);
  return res.json();
}

/** Asked once per page render, however many components need it. */
export const getCurrentUser = cache(async (): Promise<User> =>
  User.parse(await apiGet('/auth/me')),
);

export async function getDocuments(): Promise<DocumentSummary[]> {
  return DocumentList.parse(await apiGet('/documents')).documents;
}
