/** Shared helpers for the Claimcheck benchmark tooling (no API). */
import { readFileSync } from "node:fs";

export const CORPUS_KEYS = (JSON.parse(readFileSync("eval/corpus/manifest.json", "utf8")) as { papers: { key: string }[] }).papers.map((p) => p.key);

/** Same normalisation as the existing label validator: case, dashes, whitespace. */
export function normEvidence(s: string) {
  return s.toLowerCase().replace(/[‐-―−]/g, "-").replace(/\s+/g, " ");
}
