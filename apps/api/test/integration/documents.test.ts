import { randomUUID } from 'node:crypto';
import { ApiError, DocumentDetail, DocumentList } from '@doculens/shared';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import { createApp } from '../../src/app.js';
import type { Limits } from '../../src/config/limits.js';
import { citations } from '../../src/db/schema.js';
import { INGEST_QUEUE, startIngestQueue, type IngestQueue } from '../../src/ingestion/queue.js';
import { createLogger } from '../../src/lib/logger.js';
import { fakeAi } from '../fixtures/ai.js';
import { makeDocx, makeZipBomb, makeEncryptedPdf, makePdf } from '../fixtures/files.js';
import { connect, seedUser } from './helpers.js';

const WEB_ORIGIN = 'http://localhost:3000';
const logger = createLogger('silent');
const db = connect();
const admin = new pg.Client({ connectionString: inject('adminUrl') });
let queue: IngestQueue;
let app: ReturnType<typeof createApp>;
let cookie: string;

const buildApp = (limits: Partial<Limits> = {}) =>
  createApp({
    env: { WEB_ORIGIN, TRUST_PROXY_HOPS: 1 },
    logger,
    db,
    queue,
    ai: fakeAi,
    limits: { authAttemptsPerMinute: 1000, uploadsPerMinute: 1000, ...limits },
  });

async function signUp() {
  const res = await request(app)
    .post('/auth/signup')
    .set('Origin', WEB_ORIGIN)
    .send({ email: `${randomUUID()}@example.com`, password: 'correct horse battery' });
  return ((res.headers['set-cookie'] as unknown as string[])[0] ?? '').split(';')[0] ?? '';
}

function upload(
  filename: string,
  data: Buffer | string,
  fields: Record<string, string> = {},
  { target = app, as = cookie } = {},
) {
  const req = request(target).post('/documents').set('Origin', WEB_ORIGIN).set('Cookie', as);
  for (const [name, value] of Object.entries(fields)) void req.field(name, value);
  return req.attach('file', Buffer.from(data), filename);
}

const get = (path: string, as = cookie) => request(app).get(path).set('Cookie', as);
const remove = (path: string, as = cookie) =>
  request(app).delete(path).set('Origin', WEB_ORIGIN).set('Cookie', as);

async function uploaded(...args: Parameters<typeof upload>) {
  const res = await upload(...args);
  expect(res.body).not.toHaveProperty('error');
  expect(res.status).toBe(201);
  return DocumentDetail.parse(res.body);
}

function expectError(res: request.Response, status: number, code: string) {
  const { error } = ApiError.parse(res.body);
  expect({ status: res.status, code: error.code }).toEqual({ status, code });
  return error;
}

beforeAll(async () => {
  await admin.connect();
  queue = await startIngestQueue(inject('appUrl'), logger);
  app = buildApp();
});
beforeEach(async () => {
  cookie = await signUp();
});
afterAll(async () => {
  await queue.stop();
  await admin.end();
  await db.close();
});

describe('uploading', () => {
  it.each([
    ['Lease.pdf', makePdf(['one', 'two']), 'application/pdf', 2],
    [
      'Letter.docx',
      makeDocx('Dear reader'),
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      null,
    ],
    ['notes.txt', Buffer.from('Grüße, 你好'), 'text/plain', null],
    ['README.MD', Buffer.from('# Title'), 'text/markdown', null],
  ])('accepts %s', async (filename, data, mime, pageCount) => {
    const document = await uploaded(filename, data);

    expect(document).toMatchObject({
      title: filename.replace(/\.\w+$/, ''),
      activeVersion: null,
      latestVersion: { versionNo: 1, filename, mime, pageCount, status: 'queued', progress: 0 },
    });
    expect(document.latestVersion.sizeBytes).toBe(data.length);
  });

  it.each([
    ['an unknown type', 'photo.png', 'x', 415, 'unsupported_type'],
    ['a name without an extension', 'pdf', 'x', 415, 'unsupported_type'],
    ['text named .pdf', 'fake.pdf', 'plain text', 415, 'type_mismatch'],
    ['a PDF named .docx', 'fake.docx', makePdf(['x']), 415, 'type_mismatch'],
    ['a PDF named .txt', 'fake.txt', makePdf(['x']), 415, 'type_mismatch'],
    ['binary data named .txt', 'fake.txt', Buffer.from([1, 0, 2, 255]), 415, 'type_mismatch'],
    ['an empty file', 'empty.txt', '', 422, 'empty_file'],
    ['a file of only spaces', 'blank.md', ' \n\n', 422, 'empty_file'],
    ['a password-protected PDF', 'locked.pdf', makeEncryptedPdf(), 422, 'encrypted_file'],
    ['a Word document that unpacks to 1 GB', 'bomb.docx', makeZipBomb(), 422, 'too_complex'],
    ['a damaged PDF', 'broken.pdf', '%PDF-1.4\ngarbage', 422, 'corrupt_file'],
  ])('rejects %s', async (_name, filename, data, status, code) => {
    expectError(await upload(filename, data), status, code);
    expect((await get('/documents')).body).toEqual({ documents: [] });
  });

  it('rejects files that are too large or have too many pages', async () => {
    const target = buildApp({ fileBytes: 1024, pagesPerDocument: 1 });

    expectError(await upload('big.txt', 'a'.repeat(1025), {}, { target }), 413, 'file_too_large');
    expectError(
      await upload('long.pdf', makePdf(['one', 'two']), {}, { target }),
      422,
      'too_many_pages',
    );
  });

  it('keeps unusual file names and drops any folder in front', async () => {
    const { latestVersion } = await uploaded('C:\\temp\\Mietvertrag (2) – 契約.txt', 'text');
    expect(latestVersion.filename).toBe('Mietvertrag (2) – 契約.txt');
  });

  it('needs a login and a file', async () => {
    expectError(await upload('a.txt', 'a', {}, { as: 'dl_session=nope' }), 401, 'unauthenticated');
    const res = await request(app)
      .post('/documents')
      .set('Origin', WEB_ORIGIN)
      .set('Cookie', cookie)
      .field('asNew', 'true');
    expectError(res, 400, 'invalid_upload');
  });

  it('queues one job that holds only ids', async () => {
    const { latestVersion } = await uploaded('secret plans.txt', 'top secret');

    const { rows } = await admin.query<{ data: Record<string, string>; state: string }>(
      `select data, state::text from pgboss.job where name = $1 and data->>'versionId' = $2`,
      [INGEST_QUEUE, latestVersion.id],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.state).toBe('created');
    expect(Object.keys(rows[0]?.data ?? {}).sort()).toEqual(['userId', 'versionId']);
  });

  it('stores nothing when the job cannot be queued', async () => {
    const target = createApp({
      env: { WEB_ORIGIN, TRUST_PROXY_HOPS: 1 },
      logger,
      db,
      queue: { ...queue, enqueue: () => Promise.reject(new Error('queue is down')) },
      ai: fakeAi,
    });
    expectError(await upload('a.txt', 'a', {}, { target }), 500, 'internal_error');
    expect((await get('/documents')).body).toEqual({ documents: [] });
  });
});

describe('uploading something similar again', () => {
  it('points to the document that already has the same content', async () => {
    const { id } = await uploaded('a.txt', 'same');
    const error = expectError(await upload('b.txt', 'same', { asNew: 'true' }), 409, 'duplicate');
    expect(error.documentId).toBe(id);
  });

  it('allows two users to upload the same file', async () => {
    await uploaded('a.txt', 'same for both');
    await uploaded('a.txt', 'same for both', {}, { as: await signUp() });
  });

  it('asks what to do with a new file that has a known name', async () => {
    const original = await uploaded('Lease.txt', 'first');

    const error = expectError(await upload('lease.TXT', 'second'), 409, 'possible_new_version');
    expect(error.documentId).toBe(original.id);

    const updated = await uploaded('lease.TXT', 'second', { documentId: original.id });
    expect(updated.id).toBe(original.id);
    expect(updated.title).toBe('Lease');
    expect(updated.versions.map((version) => version.versionNo)).toEqual([2, 1]);

    const separate = await uploaded('Lease.txt', 'third', { asNew: 'true' });
    expect(separate.id).not.toBe(original.id);
    expect(separate.latestVersion.versionNo).toBe(1);
  });

  it('numbers versions correctly when they arrive together', async () => {
    const { id } = await uploaded('a.txt', '0');
    await Promise.all(['1', '2', '3'].map((text) => uploaded('a.txt', text, { documentId: id })));

    const { versions } = DocumentDetail.parse((await get(`/documents/${id}`)).body);
    expect(versions.map((version) => version.versionNo)).toEqual([4, 3, 2, 1]);
  });
});

describe('reading documents', () => {
  it('lists the latest version of each document, most recently changed first', async () => {
    const first = await uploaded('first.txt', '1');
    await uploaded('second.txt', '2');
    await uploaded('first.txt', '1b', { documentId: first.id });

    const { documents } = DocumentList.parse((await get('/documents')).body);
    expect(documents.map((d) => [d.title, d.latestVersion.versionNo])).toEqual([
      ['first', 2],
      ['second', 1],
    ]);
  });

  it('returns the original file under its own name', async () => {
    const data = makePdf(['hello']);
    const { id, latestVersion } = await uploaded("Bob's Lease ü.pdf", data);
    const res = await get(`/documents/${id}/versions/${latestVersion.id}/file`);

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toBe(
      "inline; filename*=UTF-8''Bob%27s%20Lease%20%C3%BC.pdf",
    );
    expect(res.headers['cache-control']).toBe('private, no-store');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(data.equals(res.body as Buffer)).toBe(true);
  });

  it('serves markdown as text, so that browsers show it', async () => {
    const { id, latestVersion } = await uploaded('a.md', '<script>alert(1)</script>');
    const res = await get(`/documents/${id}/versions/${latestVersion.id}/file`);
    expect(res.headers['content-type']).toBe('text/plain; charset=utf-8');
  });

  it("does not find a version through another document's address", async () => {
    const a = await uploaded('a.txt', 'a');
    const b = await uploaded('b.txt', 'b');
    expectError(
      await get(`/documents/${a.id}/versions/${b.latestVersion.id}/file`),
      404,
      'not_found',
    );
  });
});

describe('deleting', () => {
  it('removes the document and its files', async () => {
    const { id, latestVersion } = await uploaded('a.txt', 'a');
    expect((await remove(`/documents/${id}`)).status).toBe(204);

    expectError(await get(`/documents/${id}`), 404, 'not_found');
    expectError(await remove(`/documents/${id}`), 404, 'not_found');
    const { rowCount } = await admin.query('select from file_blobs where version_id = $1', [
      latestVersion.id,
    ]);
    expect(rowCount).toBe(0);
  });

  it('removes the text quoted in past answers', async () => {
    const user = await seedUser(db);
    expect((await remove(`/documents/${user.documentId}`, user.cookie)).status).toBe(204);

    const kept = await db.withUser(user.userId, (tx) => tx.select().from(citations));
    expect(kept).toMatchObject([
      { citedText: null, chunkId: null, documentId: null, versionId: null, documentTitle: null },
    ]);
  });
});

describe("another user's document", () => {
  it('cannot be read, changed or deleted', async () => {
    const { id, latestVersion } = await uploaded('private.txt', 'private');
    const other = await signUp();

    expect((await get('/documents', other)).body).toEqual({ documents: [] });
    expectError(await get(`/documents/${id}`, other), 404, 'not_found');
    expectError(
      await get(`/documents/${id}/versions/${latestVersion.id}/file`, other),
      404,
      'not_found',
    );
    expectError(await remove(`/documents/${id}`, other), 404, 'not_found');
    expectError(
      await upload('private.txt', 'mine now', { documentId: id }, { as: other }),
      404,
      'not_found',
    );
    expect(DocumentDetail.parse((await get(`/documents/${id}`)).body).versions).toHaveLength(1);
  });

  it.each(['not-an-id', randomUUID()])('is not found for id %s', async (id) => {
    expectError(await get(`/documents/${id}`), 404, 'not_found');
  });
});

describe('limits', () => {
  it('caps the number of documents, but not new versions of them', async () => {
    const target = buildApp({ documentsPerUser: 1 });
    const { id } = await uploaded('a.txt', 'a', {}, { target });

    expectError(await upload('b.txt', 'b', {}, { target }), 429, 'too_many_documents');
    await uploaded('a.txt', 'a2', { documentId: id }, { target });
  });

  it('caps the space used by all versions together', async () => {
    const target = buildApp({ storageBytesPerUser: 10 });
    const { id } = await uploaded('a.txt', '123456', {}, { target });

    expectError(await upload('b.txt', '12345', {}, { target }), 413, 'storage_full');
    await uploaded('a.txt', '1234', { documentId: id }, { target });
  });

  it('caps uploads per minute for each user', async () => {
    const target = buildApp({ uploadsPerMinute: 1 });
    await uploaded('a.txt', 'a', {}, { target });

    expectError(await upload('b.txt', 'b', {}, { target }), 429, 'rate_limited');
    await uploaded('b.txt', 'b', {}, { target, as: await signUp() });
  });
});

describe('POST /documents/:id/versions/:versionId/retry', () => {
  const retry = (documentId: string, versionId: string, as = cookie) =>
    request(app)
      .post(`/documents/${documentId}/versions/${versionId}/retry`)
      .set('Origin', WEB_ORIGIN)
      .set('Cookie', as);

  it('queues a failed version again, once', async () => {
    const { id, latestVersion } = await uploaded('notes.txt', 'Some notes.');
    expectError(await retry(id, latestVersion.id), 409, 'not_failed');

    await admin.query(`update document_versions set status = 'failed', error = 'x' where id = $1`, [
      latestVersion.id,
    ]);
    const res = await retry(id, latestVersion.id);
    expect(res.status).toBe(200);
    expect(DocumentDetail.parse(res.body).latestVersion).toMatchObject({
      status: 'queued',
      error: null,
    });
    const { rows } = await admin.query(`select 1 from pgboss.job where data->>'versionId' = $1`, [
      latestVersion.id,
    ]);
    expect(rows).toHaveLength(2);
    expectError(await retry(id, latestVersion.id), 409, 'not_failed');
  });

  it('does not find versions of other users or documents', async () => {
    const { id, latestVersion } = await uploaded('notes.txt', 'Some notes.');
    const other = await uploaded('other.txt', 'Other notes.');
    expectError(await retry(other.id, latestVersion.id), 404, 'not_found');
    expectError(await retry(id, latestVersion.id, await signUp()), 404, 'not_found');
  });
});
