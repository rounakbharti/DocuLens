import { ChatEvent } from '@doculens/shared';
import { apiFetch, apiFailure } from './api';

export interface QuestionOptions {
  content: string;
  /** Limits the search to these documents. */
  documentIds: string[] | undefined;
  signal: AbortSignal;
}

/** Asks a question and yields the answer while it is being written. */
export async function* askQuestion(
  conversationId: string,
  { content, documentIds, signal }: QuestionOptions,
): AsyncGenerator<ChatEvent> {
  const res = await apiFetch('POST', `/conversations/${conversationId}/messages`, {
    body: { content, documentIds },
    signal,
  });
  if (!res.ok || !res.body) throw apiFailure(await res.text());

  let buffer = '';
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    buffer += value;
    const blocks = buffer.split('\n\n');
    // The last one may still be on its way.
    buffer = blocks.pop() ?? '';
    for (const block of blocks) {
      const data = block.split('\n').find((line) => line.startsWith('data: '));
      // Blocks without data only keep the connection open.
      if (data) yield ChatEvent.parse(JSON.parse(data.slice('data: '.length)));
    }
  }
}
