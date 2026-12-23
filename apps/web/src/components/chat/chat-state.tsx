'use client';

import type { Citation } from '@doculens/shared';
import { usePathname } from 'next/navigation';
import { createContext, useContext, useRef, useState, type ReactNode, type RefObject } from 'react';
import { CitationPanel } from './citation-panel';

interface ChatState {
  /** What is typed but not sent yet. */
  draft: string;
  setDraft: (update: string | ((current: string) => string)) => void;
  /** The id of the conversation that has to send the draft as soon as its page is there. */
  sendDraftInRef: RefObject<string | undefined>;
  /** Shows a source. Set `related` for a passage that no answer could be confirmed from. */
  openCitation: (citation: Citation, related?: boolean) => void;
}

const ChatStateContext = createContext<ChatState | undefined>(undefined);

export const QUESTION_ID = 'question';
const NEW_CONVERSATION = '/app/chat';

export function useChatState(): ChatState {
  const state = useContext(ChatStateContext);
  if (!state) throw new Error('Used outside of ChatStateProvider');
  return state;
}

/**
 * Keeps what has to outlast the page of a new conversation. After the first answer, the page of
 * the saved conversation takes its place, while someone may be reading a source or typing.
 */
export function ChatStateProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [draft, setDraft] = useState('');
  const sendDraftInRef = useRef<string>(undefined);
  const [opened, setOpened] = useState<{ citation: Citation; related: boolean; path: string }>();
  const isCurrent = opened && (opened.path === pathname || opened.path === NEW_CONVERSATION);

  function close() {
    setOpened(undefined);
    // The button that opened the source may be gone, together with the page it was on.
    requestAnimationFrame(() => {
      if (document.activeElement === document.body) document.getElementById(QUESTION_ID)?.focus();
    });
  }

  return (
    <ChatStateContext
      value={{
        draft,
        setDraft,
        sendDraftInRef,
        openCitation: (citation, related = false) =>
          setOpened({ citation, related, path: pathname }),
      }}
    >
      {children}
      {isCurrent && (
        <CitationPanel citation={opened.citation} related={opened.related} onClose={close} />
      )}
    </ChatStateContext>
  );
}
