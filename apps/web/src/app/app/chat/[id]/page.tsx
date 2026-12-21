import type { Metadata } from 'next';
import { Chat } from '@/components/chat/chat';
import { getConversation, getDocuments } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Chat · DocuLens' };

export default async function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [conversation, documents] = await Promise.all([getConversation(id), getDocuments()]);

  return <Chat key={id} conversation={conversation} documents={documents} />;
}
