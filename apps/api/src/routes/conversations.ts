import {
  MAX_QUESTION_LENGTH,
  MAX_TITLE_LENGTH,
  type ChatEvent,
  type Conversation,
  type ConversationDetail,
  type ConversationList,
} from '@doculens/shared';
import { Router } from 'express';
import { z } from 'zod';
import { QuotaExhausted } from '../ai/retry.js';
import type { SessionCookie } from '../auth/session-cookie.js';
import type { Limits } from '../config/limits.js';
import { answerKeyFor, findAnswer } from '../conversations/reuse.js';
import {
  createConversation,
  deleteConversation,
  getConversation,
  getHistory,
  listConversations,
  renameConversation,
  saveTurn,
} from '../conversations/store.js';
import { openEventStream } from '../lib/event-stream.js';
import { HttpError } from '../lib/http-error.js';
import { parseBody } from '../lib/validate.js';
import { rateLimitBy } from '../middleware/rate-limit.js';
import { currentUserId, requireAuth } from '../middleware/require-auth.js';
import { answerQuestion, newDraft, publicCitations, type AnswerDeps } from '../rag/answer.js';

interface ConversationsDeps extends AnswerDeps {
  cookie: SessionCookie;
  limits: Limits;
}

const DAY = 24 * 60 * 60 * 1000;

const Rename = z.object({
  title: z
    .string()
    .trim()
    .min(1, 'Enter a name')
    .max(MAX_TITLE_LENGTH, `Names can have up to ${MAX_TITLE_LENGTH} characters`),
});

const NewMessage = z.object({
  content: z
    .string()
    .trim()
    .min(1, 'Write a question')
    .max(MAX_QUESTION_LENGTH, `Questions can have up to ${MAX_QUESTION_LENGTH} characters`),
  documentIds: z.array(z.uuid()).min(1).max(100).optional(),
});

function parseId(value: unknown): string {
  const id = z.uuid().safeParse(value);
  if (!id.success) throw new HttpError(404, 'not_found', 'Conversation not found');
  return id.data;
}

export function conversationsRouter({ cookie, limits, ...deps }: ConversationsDeps): Router {
  const { db } = deps;
  const router = Router();

  router.use(requireAuth(db, cookie));
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
  });

  router.post('/', rateLimitBy(limits.questionsPerMinute, currentUserId), async (req, res) => {
    const userId = currentUserId(req);
    const body: Conversation = await db.withUser(userId, (tx) => createConversation(tx, userId));
    res.status(201).json(body);
  });

  router.get('/', async (req, res) => {
    const body: ConversationList = {
      conversations: await db.withUser(currentUserId(req), listConversations),
    };
    res.json(body);
  });

  router.get('/:id', async (req, res) => {
    const id = parseId(req.params.id);
    const body: ConversationDetail = await db.withUser(currentUserId(req), (tx) =>
      getConversation(tx, id),
    );
    res.json(body);
  });

  router.patch('/:id', async (req, res) => {
    const id = parseId(req.params.id);
    const { title } = parseBody(Rename, req.body);
    const body: Conversation = await db.withUser(currentUserId(req), (tx) =>
      renameConversation(tx, id, title),
    );
    res.json(body);
  });

  router.delete('/:id', async (req, res) => {
    const id = parseId(req.params.id);
    await db.withUser(currentUserId(req), (tx) => deleteConversation(tx, id));
    res.status(204).end();
  });

  router.post(
    '/:id/messages',
    rateLimitBy(limits.questionsPerMinute, currentUserId),
    rateLimitBy(limits.questionsPerDay, currentUserId, {
      windowMs: DAY,
      message: `You can ask up to ${limits.questionsPerDay} questions a day. Try again tomorrow.`,
    }),
    async (req, res) => {
      const conversationId = parseId(req.params.id);
      const { content, documentIds } = parseBody(NewMessage, req.body);
      const userId = currentUserId(req);
      const askedAt = new Date();
      // Before the stream starts, so that a missing conversation is a normal 404.
      const { history, answerKey, known } = await db.withUser(userId, async (tx) => {
        const history = await getHistory(tx, conversationId);
        const answerKey = await answerKeyFor(tx, { text: content, documentIds, history });
        return { history, answerKey, known: await findAnswer(tx, answerKey) };
      });

      const stream = openEventStream<ChatEvent>(res);
      const answer = known ?? newDraft();
      const save = (retryAt?: Date) =>
        db.withUser(userId, (tx) =>
          saveTurn(tx, {
            conversationId,
            userId,
            question: content,
            askedAt,
            answer,
            answerKey,
            retryAt,
          }),
        );
      try {
        if (known) {
          stream.send({ type: 'citations', citations: publicCitations(known.citations) });
          stream.send({ type: 'delta', text: known.content });
        } else {
          await answerQuestion(
            { ...deps, logger: req.log },
            { userId, text: content, documentIds, history },
            answer,
            (event) => stream.send(event),
            stream.signal,
          );
        }
        stream.send({ type: 'done', message: await save() });
      } catch (err) {
        const retryAt = err instanceof QuotaExhausted ? err.resetsAt : undefined;
        if (!stream.signal.aborted) {
          if (retryAt) req.log.warn({ retryAt }, 'the ai quota is used up');
          else req.log.error({ err }, 'could not answer a question');
          answer.status = 'error';
        }
        // Keeps the question, and as much of the answer as there is.
        await save(retryAt).catch((saveError: unknown) => {
          // The conversation may have been deleted in the meantime.
          if (saveError instanceof HttpError) return;
          req.log.error({ err: saveError }, 'could not save an unfinished answer');
        });
        stream.send({ type: 'error', message: 'Something went wrong. Try asking again.' });
      }
      stream.end();
    },
  );

  return router;
}
