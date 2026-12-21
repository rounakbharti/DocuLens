import { AnswerSentence } from './prompt.js';

function parseSentence(json: string): AnswerSentence {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    // The parser's own message quotes the text, which must not reach the logs.
  }
  const sentence = AnswerSentence.safeParse(value);
  if (!sentence.success) throw new Error('The model returned an unusable sentence');
  return sentence.data;
}

/**
 * Reads an answer while the model is still writing it, and passes on each sentence as soon as it
 * is complete. Yields nothing if the model says that there is no answer.
 */
export async function* readSentences(
  stream: AsyncIterable<string>,
): AsyncGenerator<AnswerSentence> {
  let json = '';
  let position = 0;
  let depth = 0;
  let inString = false;
  let sentenceStart = 0;
  let answerable: boolean | undefined;

  for await (const piece of stream) {
    json += piece;
    for (; position < json.length; position++) {
      const char = json[position];
      if (inString) {
        // Skips the escaped character too, also when it is in the next piece.
        if (char === '\\') position++;
        else if (char === '"') inString = false;
      } else if (char === '"') {
        inString = true;
      } else if (char === '{' || char === '[') {
        depth++;
        // The answer is an object with a list of sentences, which are objects themselves.
        if (depth === 3) sentenceStart = position;
      } else if (char === '}' || char === ']') {
        depth--;
        if (depth !== 2) continue;
        answerable ??= /"answerable"\s*:\s*true/.test(json.slice(0, sentenceStart));
        if (!answerable) return;
        yield parseSentence(json.slice(sentenceStart, position + 1));
      }
    }
  }
  if (depth !== 0 || !json.includes('"answerable"')) {
    throw new Error('The model returned an unfinished answer');
  }
}
