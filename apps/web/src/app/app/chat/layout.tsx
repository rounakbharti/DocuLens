import type { ReactNode } from 'react';
import { ConversationList } from '@/components/chat/conversation-list';
import { ScopeProvider } from '@/components/chat/scope';
import { getConversations } from '@/lib/server-api';

export default async function ChatLayout({ children }: { children: ReactNode }) {
  const conversations = await getConversations();

  return (
    <div className="flex min-h-0 flex-1 flex-col md:flex-row">
      <ConversationList conversations={conversations} />
      <main className="flex min-h-0 min-w-0 flex-1">
        <ScopeProvider>{children}</ScopeProvider>
      </main>
    </div>
  );
}
