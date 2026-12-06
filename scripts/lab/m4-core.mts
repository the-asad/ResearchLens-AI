/** Shared corpus / metrics helpers for the Milestone 4 experiments (offline, public corpus). */
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { STRATEGIES, type LabChunk } from "./chunking.mjs";
import { estimateTokens } from "../../src/lib/rag/chunker";
import { mean } from "../../src/lib/rag/eval-metrics";
import type { Block } from "../../src/lib/rag/pdf/types";

export type Group = { paper: string; pages: number[]; evidence: string[] };
export type Q = { id: string; type: string; question: string; groups?: Group[]; unanswerable?: boolean };

export const manifest = JSON.parse(readFileSync("eval/corpus/manifest.json", "utf8")) as { papers: { key: string; title: string }[] };
export const titles = new Map(manifest.papers.map((p) => [p.key, p.title]));
export const dataset = JSON.parse(readFileSync("eval/datasets/multi-paper-v1.json", "utf8")) as { questions: Q[] };
export const answerable = dataset.questions.filter((q) => !q.unanswerable);
export const blocks = new Map(manifest.papers.map((p) => [p.key, (JSON.parse(readFileSync(`eval/cache/extract/${p.key}.json`, "utf8")) as { blocks: Block[] }).blocks]));

/**
 * Fixed dev/test split (decided before any Milestone 4 experiment): sha1(id) parity. Parameters
 * (weights, thresholds) are selected on DEV only and reported on TEST and ALL.
 */
export const split = (q: Q) => (parseInt(createHash("sha1").update(q.id).digest("hex").slice(0, 2), 16) % 2 === 0 ? "dev" : "test");

export function units(strategy: string, papers = manifest.papers.map((p) => p.key)): LabChunk[] {
  const s = STRATEGIES.find((x) => x.id === strategy)!;
  return papers.flatMap((p) => s.build(p, blocks.get(p)!));
}

const norm = (s: string) => s.toLowerCase().replace(/[‐-―−]/g, "-").replace(/\s+/g, " ");
export const isRelevant = (u: LabChunk, g: Group) =>
  u.paper === g.paper && g.pages.some((p) => p >= u.pageStart && p <= u.pageEnd) && g.evidence.some((e) => norm(u.content).includes(norm(e)));

/** Single-paper questions: every evidence group is in the same paper. */
export const targetPaper = (q: Q) => (q.groups && new Set(q.groups.map((g) => g.paper)).size === 1 ? q.groups[0].paper : null);

export function score(all: LabChunk[], q: Q, ranking: LabChunk[]) {
  const groups = q.groups!;
  const relAny = (u: LabChunk) => groups.some((g) => isRelevant(u, g));
  const cov = (K: number) => groups.filter((g) => ranking.slice(0, K).some((u) => isRelevant(u, g))).length / groups.length;
  const first = ranking.findIndex(relAny);
  const nRel = all.filter(relAny).length;
  const ndcg = (K: number) => {
    let dcg = 0, idcg = 0;
    ranking.slice(0, K).forEach((u, i) => { if (relAny(u)) dcg += 1 / Math.log2(i + 2); });
    for (let i = 0; i < Math.min(nRel, K); i++) idcg += 1 / Math.log2(i + 2);
    return idcg ? dcg / idcg : 0;
  };
  const papers = new Set(groups.map((g) => g.paper));
  const top5 = ranking.slice(0, 5);
  return {
    "R@1": cov(1), "R@3": cov(3), "R@5": cov(5), "R@10": cov(10), MRR: first < 0 ? 0 : 1 / (first + 1),
    "nDCG@5": ndcg(5), "nDCG@10": ndcg(10),
    wrongDoc5: top5.length ? top5.filter((u) => !papers.has(u.paper)).length / top5.length : 0,
    docsInTop5: new Set(top5.map((u) => u.paper)).size,
    ctxTokens5: top5.reduce((n, u) => n + estimateTokens(u.content), 0),
    firstRelevant: first < 0 ? null : first + 1,
  };
}

export type Row = ReturnType<typeof score>;
export function agg(rows: Row[]) {
  const keys = ["R@1", "R@3", "R@5", "R@10", "MRR", "nDCG@5", "nDCG@10", "wrongDoc5", "docsInTop5", "ctxTokens5"] as const;
  return Object.fromEntries([["n", rows.length], ...keys.map((k) => [k, Math.round(mean(rows.map((r) => r[k] as number)) * 1000) / 1000])]);
}

export const dot = (a: number[], b: number[]) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
