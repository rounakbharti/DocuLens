import { cosineDistance, eq, sql } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import {
  chunks,
  citations,
  documents,
  documentVersions,
  EMBEDDING_DIMENSIONS,
  fileBlobs,
} from '../../src/db/schema.js';
import { connect, seedUser, type SeededUser } from './helpers.js';

const db = connect();
const admin = new pg.Client({ connectionString: inject('adminUrl') });
let user: SeededUser;

beforeAll(() => admin.connect());
beforeEach(async () => {
  user = await seedUser(db);
});
afterAll(async () => {
  await admin.end();
  await db.close();
});

describe('deleting a document', () => {
  it('removes its content and keeps the citations without their source', async () => {
    await db.withUser(user.userId, (tx) =>
      tx.delete(documents).where(eq(documents.id, user.documentId)),
    );

    // Counted as the admin, so nothing is hidden by row-level security.
    const { rows } = await admin.query(
      `select (select count(*)::int from document_versions where user_id = $1) as versions,
              (select count(*)::int from file_blobs where user_id = $1) as blobs,
              (select count(*)::int from chunks where user_id = $1) as chunks`,
      [user.userId],
    );
    expect(rows).toEqual([{ versions: 0, blobs: 0, chunks: 0 }]);

    const kept = await db.withUser(user.userId, (tx) => tx.select().from(citations));
    expect(kept).toMatchObject([
      { userId: user.userId, chunkId: null, documentId: null, versionId: null },
    ]);
  });
});

describe('deleting a version', () => {
  it('leaves the document without an active version', async () => {
    const [document] = await db.withUser(user.userId, async (tx) => {
      await tx.delete(documentVersions);
      return tx.select().from(documents);
    });
    expect(document).toMatchObject({ id: user.documentId, activeVersionId: null });
  });
});

describe('stored content', () => {
  it('returns file bytes unchanged', async () => {
    const [blob] = await db.withUser(user.userId, (tx) => tx.select().from(fileBlobs));
    expect(blob?.data.toString()).toBe('%PDF');
  });

  it('finds chunks by meaning and by words', async () => {
    const query = Array.from({ length: EMBEDDING_DIMENSIONS }, (_, i) => (i === 0 ? 1 : 0));

    const [chunk] = await db.withUser(user.userId, (tx) =>
      tx
        .select({
          id: chunks.id,
          distance: cosineDistance(chunks.embedding, query).mapWith(Number),
          // "agreement" is only in the context header, "refund" matches "refunded" by stem.
          matches: sql<boolean>`${chunks.tsv} @@ websearch_to_tsquery('english', 'agreement refund')`,
        })
        .from(chunks),
    );
    expect(chunk).toEqual({ id: user.chunkId, distance: 0, matches: true });
  });

  it('has the vector and full-text indexes', async () => {
    const { rows } = await admin.query<{ indexdef: string }>(
      "select indexdef from pg_indexes where tablename = 'chunks'",
    );
    const definitions = rows.map((row) => row.indexdef).join('\n');
    expect(definitions).toMatch(/USING hnsw \(embedding vector_cosine_ops\)/);
    expect(definitions).toMatch(/USING gin \(tsv\)/);
  });
});
