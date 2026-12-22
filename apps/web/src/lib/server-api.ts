import 'server-only';
import {
  ConversationDetail,
  ConversationList,
  DocumentList,
  Usage,
  User,
  type Conversation,
  type DocumentSummary,
} from '@doculens/shared';
import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { cache } from 'react';
import { apiUrl } from './api-url';

/** Calls the API as the visitor. Someone who is not logged in is sent to the login page. */
async function apiGet(path: string): Promise<unknown> {
  const res = await fetch(`${apiUrl()}${path}`, {
    headers: { cookie: (await cookies()).toString() },
    cache: 'no-store',
  });
  if (res.status === 401) redirect('/login');
  if (res.status === 404) notFound();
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

export async function getUsage(): Promise<Usage> {
  return Usage.parse(await apiGet('/usage'));
}

export async function getConversations(): Promise<Conversation[]> {
  return ConversationList.parse(await apiGet('/conversations')).conversations;
}

export async function getConversation(id: string): Promise<ConversationDetail> {
  return ConversationDetail.parse(await apiGet(`/conversations/${encodeURIComponent(id)}`));
}
