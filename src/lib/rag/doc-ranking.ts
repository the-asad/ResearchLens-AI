/**
 * Document-aware ranking primitives (pure, unit-tested). Selected on the dev split of the
 * 13-paper benchmark (eval/results/m4, ADR 0011):
 *  - single-paper intent: soft document prior on min-max-normalised scores (β = 2); recall-safe —
 *    every candidate stays rankable, other papers are only demoted, never excluded;
 *  - multi-paper intent: per-document cap in the top-k (no prior), for source diversity.
 */
export type Scored<T> = { item: T; doc: string; score: number };

const minmax = (xs: number[]) => {
  const lo = Math.min(...xs), hi = Math.max(...xs);
  return (x: number) => (hi > lo ? (x - lo) / (hi - lo) : 0);
};

/** final = norm(chunk score) + β · norm(document score). Scores of both are normalised per query. */
export function rankWithDocumentPrior<T>(candidates: Scored<T>[], docScores: Map<string, number>, beta = 2): Scored<T>[] {
  if (!candidates.length) return [];
  const nc = minmax(candidates.map((c) => c.score));
  const nd = minmax([...docScores.values()]);
  return candidates
    .map((c) => ({ c, s: nc(c.score) + beta * nd(docScores.get(c.doc) ?? Math.min(...docScores.values())) }))
    .sort((a, b) => b.s - a.s)
    .map((x) => x.c);
}

/** At most `cap` items per document among the first `head` positions; the rest keep their order after. */
export function capPerDocument<T>(ranked: Scored<T>[], cap = 2, head = 10): Scored<T>[] {
  const n = new Map<string, number>();
  const first: Scored<T>[] = [];
  const rest: Scored<T>[] = [];
  for (const c of ranked) {
    const k = n.get(c.doc) ?? 0;
    if (k < cap && first.length < head) {
      first.push(c);
      n.set(c.doc, k + 1);
    } else rest.push(c);
  }
  return [...first, ...rest];
}
