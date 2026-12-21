/** The usual constant for reciprocal rank fusion. Keeps the very first ranks from dominating. */
const K = 60;

/** Orders ids by how high they rank across all lists, best first. */
export function fuseRankings(rankings: string[][]): string[] {
  const scores = new Map<string, number>();
  for (const ranking of rankings) {
    ranking.forEach((id, index) => {
      scores.set(id, (scores.get(id) ?? 0) + 1 / (K + index + 1));
    });
  }
  return [...scores].sort(([, a], [, b]) => b - a).map(([id]) => id);
}

/**
 * Takes the best `limit` items without letting one document crowd out the others. Places that
 * would stay empty go to the next best items after all.
 */
export function pickSources<T extends { documentId: string }>(
  ranked: T[],
  { limit, perDocument }: { limit: number; perDocument: number },
): T[] {
  const counts = new Map<string, number>();
  const picked = new Set<T>();
  for (const item of ranked) {
    const count = counts.get(item.documentId) ?? 0;
    if (count >= perDocument || picked.size === limit) continue;
    counts.set(item.documentId, count + 1);
    picked.add(item);
  }
  for (const item of ranked) {
    if (picked.size === limit) break;
    picked.add(item);
  }
  return ranked.filter((item) => picked.has(item));
}
