import {
  Conversation,
  ConversationDetail,
  type ChatEvent,
  type Citation,
  type Message,
} from '@doculens/shared';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { apiRequest, errorMessage } from '@/lib/api';
import { askQuestion } from '@/lib/chat-stream';

/** The turn that is being answered. It becomes two messages once the API has saved it. */
export interface PendingTurn {
  question: string;
  step: 'searching' | 'answering' | 'busy';
  content: string;
  citations: Citation[];
}

function apply(turn: PendingTurn, event: ChatEvent): PendingTurn {
  switch (event.type) {
    case 'status':
      return { ...turn, step: event.step };
    case 'citations':
      return { ...turn, citations: [...turn.citations, ...event.citations] };
    case 'delta':
      return { ...turn, content: turn.content + event.text };
    default:
      return turn;
  }
}

/** Repeating a question that failed without a word of an answer replaces that attempt. */
export function withoutFailedAttempt(messages: Message[], question: string): Message[] {
  const [asked, answer] = messages.slice(-2);
  const isRepeated =
    answer?.status === 'error' && answer.content === '' && asked?.content === question;
  return isRepeated ? messages.slice(0, -2) : messages;
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A conversation and the question being answered. Without a conversation, asking starts one. */
export function useChat(initial: ConversationDetail | undefined) {
  const router = useRouter();
  const [messages, setMessages] = useState<Message[]>(initial?.messages ?? []);
  const [pending, setPending] = useState<PendingTurn>();
  const [failure, setFailure] = useState('');
  /** The id of a new conversation while its own page is on the way. */
  const [movingTo, setMovingTo] = useState<string>();
  const conversationId = useRef(initial?.id);
  const running = useRef<AbortController>(undefined);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      running.current?.abort();
    };
  }, []);

  /**
   * Gets the messages as the API saved them, which it does shortly after an answer is cut off.
   * Returns false if there is nothing new, because the question never got there.
   */
  async function reload(id: string): Promise<boolean> {
    for (let attempt = 0; attempt < 10; attempt++) {
      const saved = ConversationDetail.parse(await apiRequest('GET', `/conversations/${id}`));
      if (saved.messages.at(-1)?.id !== messages.at(-1)?.id) {
        setMessages(saved.messages);
        return true;
      }
      await pause(200);
    }
    return false;
  }

  /** Returns whether the question was accepted. If not, `failure` says why. */
  async function ask(question: string, documentIds: string[] | undefined): Promise<boolean> {
    const controller = new AbortController();
    running.current = controller;
    setFailure('');
    setPending({ question, step: 'searching', content: '', citations: [] });

    let started = false;
    let answer: Message | undefined;
    try {
      conversationId.current ??= Conversation.parse(await apiRequest('POST', '/conversations')).id;
      const id = conversationId.current;
      const { signal } = controller;
      try {
        for await (const event of askQuestion(id, { content: question, documentIds, signal })) {
          started = true;
          if (event.type === 'done') answer = event.message;
          else setPending((turn) => turn && apply(turn, event));
        }
      } catch (err) {
        if (!signal.aborted && !started) throw err;
      }
      // The page is gone, and with it the need to show anything.
      if (!mounted.current) return true;

      if (answer) {
        const asked: Message = {
          id: `question-${answer.id}`,
          role: 'user',
          content: question,
          status: null,
          retryAt: null,
          createdAt: answer.createdAt,
          citations: [],
        };
        setMessages([...withoutFailedAttempt(messages, question), asked, answer]);
      } else if (!(await reload(id)) && !started) {
        return false;
      }
      if (!initial) {
        setMovingTo(id);
        router.replace(`/app/chat/${id}`);
      }
      // For the list of conversations, which is now in a different order.
      router.refresh();
      return true;
    } catch (err) {
      setFailure(errorMessage(err));
      return started;
    } finally {
      setPending(undefined);
    }
  }

  return { messages, pending, failure, movingTo, ask, stop: () => running.current?.abort() };
}
