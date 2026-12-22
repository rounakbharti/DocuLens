import { sql, type SQL } from 'drizzle-orm';
import type { Embedder, Reranker } from '../ai/types.js';
import type { Database, Tx } from '../db/client.js';
import type { Logger } from '../lib/logger.js';
import { fuseRankings, pickSources } from './fusion.js';
import type { PageOffsets } from './verify.js';

export const RETRIEVAL = {
  /** How many passages each of the two searches finds. */
  candidates: 40,
  /** How many of them the reranker looks at. */
  reranked: 30,
  /** How many the language model gets, */
  sources: 8,
  /** and how many of those can be from the same document while others match too. */
  perDocument: 4,
};

export interface Source {
  chunkId: string;
  documentId: string;
  documentTitle: string;
  versionId: string;
  versionNo: number;
  section: string | null;
  text: string;
  contextHeader: string;
  pageStart: number | null;
  pageEnd: number | null;
  pageOffsets: PageOffsets | null;
}

export interface Retrieved {
  sources: Source[];
  /**
   * How well the best passage fits the question, from 0 to 1. Missing when the reranker was busy
   * or had no room for every candidate, because the best passage could then be another one.
   */
  relevance?: number;
}

export interface RetrieveDeps {
  db: Database;
  embedder: Embedder;
  reranker: Reranker;
  logger: Logger;
}

export interface Search {
  userId: string;
  query: string;
  /** Searches only these documents. */
  documentIds?: string[] | undefined;
}

const inScope = (documentIds: string[] | undefined): SQL =>
  documentIds ? sql`d.id = any(${sql.param(documentIds)}::uuid[])` : sql`true`;

/** Whether there is anything to search. */
export async function hasReadyDocuments(tx: Tx, documentIds?: string[]): Promise<boolean> {
  const { rows } = await tx.execute(
    sql`select 1 from documents d
        where d.active_version_id is not null and ${inScope(documentIds)} limit 1`,
  );
  return rows.length > 0;
}

/**
 * Searches by meaning and by words, in the active version of each document. Row-level security
 * limits both to the user's own.
 */
async function findCandidates(tx: Tx, search: Search, embedding: number[] | undefined) {
  // The index is shared by all users. Without this, a search could stop at the nearest entries
  // and find that none of them belong to this one.
  await tx.execute(sql`select set_config('hnsw.iterative_scan', 'strict_order', true)`);

  const searchable = sql`chunks c join documents d
    on d.id = c.document_id and d.active_version_id = c.version_id
    where ${inScope(search.documentIds)}`;
  const distance = sql`c.embedding <=> ${JSON.stringify(embedding ?? [])}::vector`;
  const byMeaning = embedding
    ? sql`(select 'meaning' as search, id, row_number() over (
             order by distance, title, ordinal, id) as rank
           from (select c.id, d.title, c.ordinal, ${distance} as distance from ${searchable}
                 order by ${distance} limit ${RETRIEVAL.candidates}) nearest)
          union all`
    : sql``;
  // Any of the words will do. Requiring all of them would rule out most natural questions.
  const words = sql`replace(plainto_tsquery('english', ${search.query})::text, '&', '|')::tsquery`;
  const { rows } = await tx.execute<{ search: string } & Source & Record<string, unknown>>(
    sql`with candidates as (
          ${byMeaning}
          (select 'words' as search, c.id,
             row_number() over (
               order by ts_rank_cd(c.tsv, ${words}) desc, d.title, c.ordinal, c.id) as rank
           from ${searchable} and c.tsv @@ ${words}
           order by rank limit ${RETRIEVAL.candidates})
        )
        select f.search, c.id as "chunkId", c.text, c.context_header as "contextHeader",
          c.section_path as section, c.page_start as "pageStart", c.page_end as "pageEnd",
          c.page_offsets as "pageOffsets", d.id as "documentId", d.title as "documentTitle",
          v.id as "versionId", v.version_no as "versionNo"
        from candidates f
        join chunks c on c.id = f.id
        join documents d on d.id = c.document_id
        join document_versions v on v.id = c.version_id
        order by f.search, f.rank`,
  );

  const sources = new Map(rows.map(({ search: _, ...source }) => [source.chunkId, source]));
  const ranking = (name: string) =>
    rows.filter((row) => row.search === name).map((row) => row.chunkId);
  return fuseRankings([ranking('meaning'), ranking('words')]).flatMap(
    (id): Source[] | Source => sources.get(id) ?? [],
  );
}

/**
 * Finds the passages most likely to answer a question. Searching by meaning and reranking depend
 * on an outside service. When that is busy, the search makes do without.
 */
export async function retrieve(
  { db, embedder, reranker, logger }: RetrieveDeps,
  search: Search,
  signal: AbortSignal,
): Promise<Retrieved> {
  let embedding: number[] | undefined;
  try {
    embedding = await embedder.embedQuery(search.query, { signal });
  } catch (err) {
    signal.throwIfAborted();
    logger.warn({ err }, 'searching by words only');
  }

  const candidates = await db.withUser(search.userId, (tx) =>
    findCandidates(tx, search, embedding),
  );

  let ranked = candidates;
  let relevance: number | undefined;
  if (candidates.length > 0) {
    try {
      const passages = candidates
        .slice(0, RETRIEVAL.reranked)
        .map(({ contextHeader, text }) => `${contextHeader}\n\n${text}`);
      const order = await reranker.rerank(search.query, passages, passages.length, { signal });
      const best = order.flatMap(({ index }): Source[] | Source => candidates[index] ?? []);
      if (order.length === passages.length) relevance = order[0]?.score;
      // The reranker may not have had room for all of them.
      ranked = [...new Set([...best, ...candidates])];
    } catch (err) {
      signal.throwIfAborted();
      logger.warn({ err }, 'answering without reranking');
    }
  }
  return {
    sources: pickSources(ranked, {
      limit: RETRIEVAL.sources,
      perDocument: RETRIEVAL.perDocument,
    }),
    ...(relevance !== undefined && { relevance }),
  };
}
