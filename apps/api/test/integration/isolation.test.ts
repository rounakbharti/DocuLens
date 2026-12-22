import { randomUUID } from 'node:crypto';
import { getTableName } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import * as schema from '../../src/db/schema.js';
import { connect, seedUser, type SeededUser } from './helpers.js';

const { users, documents, chunks } = schema;
const ownedTables = [
  schema.sessions,
  documents,
  schema.documentVersions,
  schema.fileBlobs,
  chunks,
  schema.conversations,
  schema.messages,
  schema.citations,
];

const db = connect();
const app = new pg.Client({ connectionString: inject('appUrl') });
let alice: SeededUser;
let bob: SeededUser;

beforeAll(async () => {
  await app.connect();
  alice = await seedUser(db);
  bob = await seedUser(db);
});

afterAll(async () => {
  await app.end();
  await db.close();
});

describe('row-level security', () => {
  it.each(ownedTables.map((table) => [getTableName(table), table] as const))(
    'shows a user only their own rows in %s',
    async (_name, table) => {
      const rows = await db.withUser(alice.userId, (tx) =>
        tx.select({ userId: table.userId }).from(table),
      );
      expect(rows).toEqual([{ userId: alice.userId }]);
    },
  );

  it('shows a user only their own account', async () => {
    const rows = await db.withUser(alice.userId, (tx) => tx.select({ id: users.id }).from(users));
    expect(rows).toEqual([{ id: alice.userId }]);
  });

  it("leaves other users' rows alone when updating and deleting without a filter", async () => {
    const stranger = randomUUID();
    await db.withUser(stranger, async (tx) => {
      expect((await tx.update(documents).set({ title: 'taken' })).rowCount).toBe(0);
      expect((await tx.update(chunks).set({ text: 'taken' })).rowCount).toBe(0);
      expect((await tx.delete(chunks)).rowCount).toBe(0);
      expect((await tx.delete(documents)).rowCount).toBe(0);
    });

    const rows = await db.withUser(bob.userId, (tx) =>
      tx.select({ title: documents.title }).from(documents),
    );
    expect(rows).toEqual([{ title: 'Lease' }]);
  });

  it('rejects rows written on behalf of someone else', async () => {
    const insert = db.withUser(alice.userId, (tx) =>
      tx.insert(documents).values({ userId: bob.userId, title: 'planted' }),
    );
    await expect(insert).rejects.toMatchObject({ cause: { code: '42501' } });
  });

  it("rejects references to another user's document", async () => {
    const insert = db.withUser(alice.userId, (tx) =>
      tx.insert(schema.documentVersions).values({
        documentId: bob.documentId,
        userId: alice.userId,
        versionNo: 2,
        filename: 'x.pdf',
        mime: 'application/pdf',
        sizeBytes: 1,
        sha256: 'x',
      }),
    );
    await expect(insert).rejects.toMatchObject({ cause: { code: '23503' } });
  });

  it('returns nothing when no user is set, also after the connection served one', async () => {
    const count = async () =>
      (await app.query('select id from documents union all select id from chunks')).rowCount;

    expect(await count()).toBe(0);

    await app.query('begin');
    await app.query("select set_config('app.user_id', $1, true)", [alice.userId]);
    expect(await count()).toBe(2);
    await app.query('commit');

    expect(await count()).toBe(0);
  });

  it('is enabled and forced on every table with user data', async () => {
    const { rows } = await app.query(
      `select relname from pg_class c
        where relnamespace = 'public'::regnamespace and relkind in ('r', 'p')
          -- Only counts requests, for all users together.
          and relname <> 'ai_usage'
          and not (relrowsecurity and relforcerowsecurity
                   and exists (select from pg_policy where polrelid = c.oid))`,
    );
    expect(rows).toEqual([]);
  });

  it('cannot be bypassed by the app role', async () => {
    const { rows } = await app.query(
      `select rolsuper, rolbypassrls,
              exists (select from pg_class
                       where relowner = r.oid and relnamespace = 'public'::regnamespace) as owns_tables
         from pg_roles r where rolname = current_user`,
    );
    expect(rows).toEqual([{ rolsuper: false, rolbypassrls: false, owns_tables: false }]);
  });
});

describe('login lookups', () => {
  it('finds a user by email in any case', async () => {
    expect(await db.findUserByEmail(alice.email.toUpperCase())).toEqual({
      id: alice.userId,
      passwordHash: 'hash',
    });
    expect(await db.findUserByEmail('nobody@example.com')).toBeUndefined();
  });

  it('finds a live session and ignores an expired one', async () => {
    expect(await db.findSession(alice.sessionId)).toMatchObject({ userId: alice.userId });

    const expired = randomUUID();
    await db.withUser(bob.userId, (tx) =>
      tx
        .insert(schema.sessions)
        .values({ id: expired, userId: bob.userId, expiresAt: new Date(Date.now() - 1000) }),
    );
    expect(await db.findSession(expired)).toBeUndefined();
  });
});
