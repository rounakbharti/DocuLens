import type { Metadata } from 'next';
import { Chat } from '@/components/chat/chat';
import { getDocuments } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Chat · DocuLens' };

export default async function NewChatPage() {
  return <Chat documents={await getDocuments()} />;
}
