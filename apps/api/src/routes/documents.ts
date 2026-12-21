import type { DocumentDetail, DocumentList } from '@doculens/shared';
import { Router } from 'express';
import { z } from 'zod';
import type { SessionCookie } from '../auth/session-cookie.js';
import type { Limits } from '../config/limits.js';
import type { Database } from '../db/client.js';
import { inspectFile } from '../documents/inspect-file.js';
import {
  deleteDocument,
  deleteOldVersions,
  getDocument,
  getFile,
  listDocuments,
  retryVersion,
  saveUpload,
} from '../documents/store.js';
import type { IngestQueue } from '../ingestion/queue.js';
import { HttpError } from '../lib/http-error.js';
import { parseBody } from '../lib/validate.js';
import { rateLimitBy } from '../middleware/rate-limit.js';
import { receiveFile } from '../middleware/receive-file.js';
import { currentUserId, requireAuth } from '../middleware/require-auth.js';

interface DocumentsDeps {
  db: Database;
  cookie: SessionCookie;
  queue: IngestQueue;
  limits: Limits;
}

const UploadFields = z.object({
  documentId: z.uuid().optional(),
  asNew: z.stringbool().default(false),
});

const Deletion = z.object({ deleteConversations: z.boolean().default(false) });

const Filename = z
  .string()
  // Some clients send a path. Control characters could break headers and logs.
  .transform((name) =>
    (name.split(/[\\/]/).at(-1) ?? '')
      .replace(/\p{Cc}/gu, '')
      .normalize('NFC')
      .trim(),
  )
  .pipe(z.string().min(1).max(255));

function parseId(value: unknown): string {
  const id = z.uuid().safeParse(value);
  if (!id.success) throw new HttpError(404, 'not_found', 'Document not found');
  return id.data;
}

function inlineDisposition(filename: string): string {
  const encoded = encodeURIComponent(filename).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `inline; filename*=UTF-8''${encoded}`;
}

export function documentsRouter({ db, cookie, queue, limits }: DocumentsDeps): Router {
  const router = Router();

  router.use(requireAuth(db, cookie));
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
  });

  router.post(
    '/',
    rateLimitBy(limits.uploadsPerMinute, currentUserId),
    receiveFile(limits.fileBytes),
    async (req, res) => {
      const { documentId, asNew } = parseBody(UploadFields, req.body ?? {});
      if (!req.file) throw new HttpError(400, 'invalid_upload', 'Choose a file to upload.');
      const filename = Filename.safeParse(req.file.originalname);
      if (!filename.success) {
        throw new HttpError(400, 'invalid_filename', 'This file’s name is missing or too long.');
      }

      const userId = currentUserId(req);
      const data = req.file.buffer;
      const file = await inspectFile(filename.data, data, limits.pagesPerDocument);
      const body: DocumentDetail = await db.withUser(userId, (tx) =>
        saveUpload(tx, queue, limits, {
          userId,
          filename: filename.data,
          data,
          file,
          documentId,
          asNew,
        }),
      );
      res.status(201).json(body);
    },
  );

  router.get('/', async (req, res) => {
    const body: DocumentList = { documents: await db.withUser(currentUserId(req), listDocuments) };
    res.json(body);
  });

  router.get('/:id', async (req, res) => {
    const id = parseId(req.params.id);
    const body: DocumentDetail = await db.withUser(currentUserId(req), (tx) => getDocument(tx, id));
    res.json(body);
  });

  router.get('/:id/versions/:versionId/file', async (req, res) => {
    const id = parseId(req.params.id);
    const versionId = parseId(req.params.versionId);
    const file = await db.withUser(currentUserId(req), (tx) => getFile(tx, id, versionId));

    // Browsers download Markdown but can show it as plain text.
    const type = file.mime.startsWith('text/') ? 'text/plain; charset=utf-8' : file.mime;
    res.set({ 'Content-Type': type, 'Content-Disposition': inlineDisposition(file.filename) });
    res.send(file.data);
  });

  router.post(
    '/:id/versions/:versionId/retry',
    rateLimitBy(limits.uploadsPerMinute, currentUserId),
    async (req, res) => {
      const id = parseId(req.params.id);
      const versionId = parseId(req.params.versionId);
      const userId = currentUserId(req);
      const body: DocumentDetail = await db.withUser(userId, (tx) =>
        retryVersion(tx, queue, userId, id, versionId),
      );
      res.json(body);
    },
  );

  router.delete('/:id/versions/old', async (req, res) => {
    const id = parseId(req.params.id);
    const body: DocumentDetail = await db.withUser(currentUserId(req), (tx) =>
      deleteOldVersions(tx, queue, id),
    );
    res.json(body);
  });

  router.delete('/:id', async (req, res) => {
    const id = parseId(req.params.id);
    const options = parseBody(Deletion, req.body ?? {});
    await db.withUser(currentUserId(req), (tx) => deleteDocument(tx, queue, id, options));
    res.status(204).end();
  });

  return router;
}
