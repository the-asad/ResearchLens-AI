/**
 * Claimcheck split assignment and freeze hashes (pure). Shared by the builder and the unit tests so CI
 * fails if anyone edits a frozen test claim or moves a claim between splits.
 */
import { createHash } from "node:crypto";
import type { Claim } from "./schema";

export type Split = "train" | "dev" | "test";
export const SPLIT_RATIOS = { train: 0.3, dev: 0.3 } as const;
/** Synthetic claims may not exceed this share of the test split. */
export const MAX_SYNTHETIC_TEST_SHARE = 0.4;

export function splitOf(group: string): Split {
  const u = parseInt(createHash("sha256").update(`claimcheck-v1:${group}`).digest("hex").slice(0, 8), 16) / 2 ** 32;
  return u < SPLIT_RATIOS.train ? "train" : u < SPLIT_RATIOS.train + SPLIT_RATIOS.dev ? "dev" : "test";
}

const hash = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex");

/** Frozen content: wording, scope, provenance and atom structure. Never changes for a test claim. */
export const contentSha = (c: Claim) =>
  hash({ id: c.id, claim: c.claim, origin: c.origin, author: c.author, source: c.source, parents: c.parents, perturbation: c.perturbation, scope: c.scope, atoms: c.atoms.map((a) => ({ id: a.id, text: a.text, type: a.type, spans: a.spans })) });

/** Gold labels. May change only via a logged adjudication, and only before the test split was ever read. */
export const labelSha = (c: Claim) =>
  hash({ verdict: c.verdict, consensus: c.consensus, reasons: c.reasons, categories: c.categories, atoms: c.atoms.map((a) => ({ verdict: a.verdict, reasons: a.reasons, evidence: a.evidence })) });

/** Root groups: itself for H/P; the roots of its parents for synthetic claims. */
export function groupsOf(claims: Claim[]): Map<string, string[]> {
  const byId = new Map(claims.map((c) => [c.id, c]));
  const roots = (id: string): string[] => {
    const c = byId.get(id)!;
    return c.parents.length ? [...new Set(c.parents.flatMap(roots))] : [c.id];
  };
  return new Map(claims.map((c) => [c.id, roots(c.id)]));
}

/**
 * Evidence locations a claim's gold label rests on (bearing evidence only: stance ≠ NEUTRAL), at PAGE
 * granularity — conservative: two claims citing different sentences of the same page are not disjoint.
 */
export function evidencePages(c: Claim): Set<string> {
  return new Set(c.atoms.flatMap((a) => a.evidence.filter((e) => e.stance !== "NEUTRAL").flatMap((e) => e.pages.map((p) => `${e.paper}#${p}`))));
}

/**
 * Claims of `target` whose bearing evidence pages never occur in `others` (e.g. test vs train+dev).
 * Split assignment prevents perturbation leakage but not passage leakage; this slice measures
 * performance on evidence the system could not have been tuned on. Claims with no bearing evidence
 * (insufficient / not verifiable) are trivially disjoint.
 */
export function evidenceDisjointIds(target: Claim[], others: Claim[]): Set<string> {
  const seen = new Set(others.flatMap((c) => [...evidencePages(c)]));
  return new Set(target.filter((c) => [...evidencePages(c)].every((p) => !seen.has(p))).map((c) => c.id));
}
