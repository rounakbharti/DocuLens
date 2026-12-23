import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { defaultLimits } from '../src/config/limits.js';
import type { Database } from '../src/db/client.js';
import { users } from '../src/db/schema.js';
import { inspectFile } from '../src/documents/inspect-file.js';
import { getDocument, listDocuments, saveUpload } from '../src/documents/store.js';
import { ingestVersion, type IngestDeps } from '../src/ingestion/ingest-version.js';
import type { IngestJob, IngestQueue } from '../src/ingestion/queue.js';
import type { Golden } from './golden.js';

type User = Golden['user'];

export interface Fixture {
  file: string;
  /** The name it is uploaded under. A name that was used before adds a version. */
  name: string;
  user: User;
}

const own = (file: string, name: string): Fixture => ({ file, name, user: 'owner' });

/** Everything in them is made up. */
export const fixtures: Fixture[] = [
  own('fixtures/lease-v1.pdf', 'Lease Agreement.pdf'),
  own('fixtures/lease-v2.pdf', 'Lease Agreement.pdf'),
  own('fixtures/operations-handbook.pdf', 'Operations Handbook.pdf'),
  own('fixtures/labour-report.pdf', 'Regional Labour Report 2024.pdf'),
  own('../test/fixtures/scanned-fares.pdf', 'Bus Fares.pdf'),
  own('fixtures/remote-work-policy.docx', 'Remote Work Policy.docx'),
  own('fixtures/travel-policy.md', 'Travel Policy.md'),
  own('fixtures/finance-faq.txt', 'Finance FAQ.txt'),
  own('fixtures/backup-proposal.md', 'Cedar Cloud Proposal.md'),
  own('fixtures/water-report.pdf', 'Harrow Vale Water Report.pdf'),
  own('fixtures/ferry-guide.md', 'Bramble Sound Ferry Guide.md'),
  { file: 'fixtures/allotment-rules.txt', name: 'Allotment Rules.txt', user: 'visitor' },
];

export const readFixture = ({ file }: Fixture) => readFile(new URL(file, import.meta.url));

/** Creates the users and uploads and processes their documents, one after the other. */
export async function buildCorpus(
  deps: Pick<IngestDeps, 'db' | 'embedder' | 'llm' | 'logger'>,
  onDocument: (name: string) => void = () => {},
): Promise<Record<User, string>> {
  const { db } = deps;
  const ids = { owner: randomUUID(), visitor: randomUUID() };
  for (const id of Object.values(ids)) {
    await db.withUser(id, (tx) =>
      // Not a hash, so nobody can log in.
      tx.insert(users).values({ id, email: `${id}@example.com`, passwordHash: '-' }),
    );
  }

  // Without the job queue, documents are processed in order and errors end the run.
  const jobs: IngestJob[] = [];
  const queue: IngestQueue = {
    enqueue: async (_tx, job) => void jobs.push(job),
    cancel: async () => {},
    process: async () => {},
    stop: async () => {},
  };
  for (const fixture of fixtures) {
    onDocument(fixture.name);
    const userId = ids[fixture.user];
    const data = await readFixture(fixture);
    const file = await inspectFile(fixture.name, data, defaultLimits.pagesPerDocument);
    const title = fixture.name.replace(/\.[^.]+$/, '');
    const { id: documentId } = await db.withUser(userId, async (tx) => {
      const existing = (await listDocuments(tx)).find((document) => document.title === title);
      const upload = { userId, filename: fixture.name, data, file, asNew: false };
      return saveUpload(tx, queue, defaultLimits, { ...upload, documentId: existing?.id });
    });
    for (const job of jobs.splice(0)) {
      await ingestVersion(
        {
          ...deps,
          maxCharacters: defaultLimits.charactersPerDocument,
          maxVisualPages: defaultLimits.visualPagesPerDocument,
        },
        job,
        new AbortController().signal,
      );
    }
    await assertReady(db, userId, documentId);
  }
  return ids;
}

async function assertReady(db: Database, userId: string, documentId: string): Promise<void> {
  const { title, latestVersion } = await db.withUser(userId, (tx) => getDocument(tx, documentId));
  if (latestVersion.status !== 'ready') {
    throw new Error(`Could not process "${title}": ${latestVersion.error ?? latestVersion.status}`);
  }
}
