/**
 * Full-set reranker evaluation for claim-verification retrieval (Milestone 5D). TRAIN + DEV atoms with
 * bearing gold evidence — ALL of them, not only misses. Test never loaded. 0 API calls.
 *
 *   A  dense only            local bge-base-en-v1.5 over section_v1 prose (stand-in for production Gemini
 *                            embeddings; vectors from the content-addressed cache)
 *   B  dense top 30 → cross-encoder (bge-reranker-v2-m3, local q8 ONNX), rest kept in dense order
 *   C  dense top 50 → cross-encoder (phase 2, only if the time budget allows)
 * Conditional policies (rerank only some queries) are compared with thresholds chosen on TRAIN only and
 * applied unchanged to DEV.
 *
 * Performance: the cross-encoder is loaded once; every (query, passage) score is checkpointed in
 * eval/cache/retrieval-ce/pairs/ (git-ignored), scores from the earlier misses-only run are imported, so
 * a rerun scores nothing twice. Progress + ETA on stderr; --budget-s stops phase work gracefully.
 *   npx tsx scripts/claims/stance/rerank-eval.mts [--budget-s 2400]
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { env } from "@huggingface/transformers";
import { loadClaimcheck } from "../load.mjs";
import { units, titles } from "../../lab/m4-core.mjs";
import { embedders } from "../../lab/embedders.mjs";
import { RERANKERS } from "../../lab/rerankers.mjs";
import { embeddingText } from "../../../src/lib/rag/chunker";
import { analyzeClaim, qualifiersOf } from "../../../src/lib/claims/taxonomy";
import { normEvidence } from "../corpus.mjs";
import { allUnits } from "./pairs.mjs";

env.allowRemoteModels = false;
const { values } = parseArgs({ options: { "budget-s": { type: "string", default: "2400" } } });
const BUDGET_MS = Number(values["budget-s"]) * 1000;
const T0 = performance.now();
let peakRss = 0;
const rss = () => { const r = Math.round(process.memoryUsage().rss / 1e6); peakRss = Math.max(peakRss, r); return r; };
const sha = (x: unknown) => createHash("sha256").update(typeof x === "string" ? x : JSON.stringify(x)).digest("hex");
const PAIRS = "eval/cache/retrieval-ce/pairs";
mkdirSync(PAIRS, { recursive: true });

const e = embedders().find((x) => x.id === "bge-base-en-v1.5")!;
const ce = RERANKERS.find((r) => r.id === "bge-reranker-v2-m3")!;
const all = units("section_v1");
const tDense0 = performance.now();
const chunkVec = await e.embed(all.map((u) => embeddingText(titles.get(u.paper) ?? null, u)), "document");
const tables = allUnits().filter((u) => u.modality === "table");
const claims = loadClaimcheck(["train", "dev"]);
const atoms = claims.flatMap((c) => c.atoms.map((a) => ({ c, a }))).filter(({ a }) => a.evidence.some((g) => g.stance !== "NEUTRAL"));
const qVec = await e.embed(atoms.map(({ a }) => a.text), "query");
const n = (s: string) => normEvidence(s);
const dot = (x: number[], y: number[]) => { let s = 0; for (let i = 0; i < x.length; i++) s += x[i] * y[i]; return s; };

type Q = { claimId: string; atomId: string; split: string; text: string; goldStance: string; numeric: boolean; cue: boolean; tableOnly: boolean;
  dense: { idx: number; s: number }[]; rel: Set<number>; margin: number; top1: number; denseMs: number };
const qs: Q[] = atoms.map(({ c, a }, i) => {
  const t = performance.now();
  const bearing = a.evidence.filter((g) => g.stance !== "NEUTRAL");
  const evid = bearing.flatMap((g) => g.evidence.map((x) => ({ paper: g.paper, pages: g.pages, x: n(x) })));
  const scope = c.scope === "corpus" ? null : new Set(c.scope);
  const dense = all.map((u, j) => ({ idx: j, s: dot(qVec[i], chunkVec[j]) })).filter((x) => !scope || scope.has(all[x.idx].paper)).sort((x, y) => y.s - x.s);
  const rel = new Set(dense.filter((x) => { const u = all[x.idx]; return evid.some((g) => g.paper === u.paper && g.pages.some((p) => p >= u.pageStart && p <= u.pageEnd) && n(u.content).includes(g.x)); }).map((x) => x.idx));
  const inTable = evid.some((g) => tables.some((tb) => tb.paper === g.paper && n(tb.text).includes(g.x)));
  const q = qualifiersOf(a.text), an = analyzeClaim(a.text);
  return { claimId: c.id, atomId: a.id, split: c.split, text: a.text, goldStance: bearing[0].stance, numeric: an.quantities.length > 0,
    // Observable "verification-risk" cue (no gold needed): negation, comparative or universal wording.
    cue: q.negations.length > 0 || an.attributes.includes("COMPARATIVE") || an.attributes.includes("UNIVERSAL"),
    tableOnly: rel.size === 0 && inTable, dense, rel, margin: dense[0].s - dense[1].s, top1: dense[0].s, denseMs: performance.now() - t };
});
console.error(`setup ${Math.round(performance.now() - tDense0)} ms (cached vectors); ${qs.length} eligible atoms (train ${qs.filter((q) => q.split === "train").length}, dev ${qs.filter((q) => q.split === "dev").length}); RSS ${rss()} MB`);

// ---- cross-encoder scores, checkpointed per (model, query) ------------------------------------------
const pairFile = (q: Q) => `${PAIRS}/${sha([ce.id, q.text])}.json`;
const load = (q: Q): Record<string, number> => (existsSync(pairFile(q)) ? JSON.parse(readFileSync(pairFile(q), "utf8")) : {});
// Import the earlier misses-only checkpoints (same model, same top-30 lists) so nothing is rescored.
let imported = 0;
for (const q of qs) {
  const top30 = q.dense.slice(0, 30).map((x) => all[x.idx].content);
  const old = `eval/cache/retrieval-ce/${sha([ce.id, q.text, top30])}.json`;
  if (existsSync(old)) {
    const s: number[] = JSON.parse(readFileSync(old, "utf8")), m = load(q);
    top30.forEach((c, k) => { m[sha(c)] ??= s[k]; });
    writeFileSync(pairFile(q), JSON.stringify(m)); imported++;
  }
}
const scoreMs: Record<string, number[]> = { "30": [], "50": [] };
async function scoreDepth(depth: number, label: string) {
  const tPhase = performance.now(); let done = 0, complete = true;
  for (const q of qs) {
    const m = load(q);
    const need = q.dense.slice(0, depth).map((x) => all[x.idx].content).filter((c) => m[sha(c)] === undefined);
    if (need.length) {
      if (performance.now() - T0 > BUDGET_MS) { complete = false; break; }
      const t = performance.now();
      const s = await ce.score(q.text, need);
      need.forEach((c, k) => { m[sha(c)] = s[k]; });
      writeFileSync(pairFile(q), JSON.stringify(m));
      // Per-query latency normalised to the full depth (cost of scoring `depth` passages for one query).
      scoreMs[String(depth)].push(((performance.now() - t) / need.length) * depth);
    }
    done++;
    if (done % 5 === 0 || done === qs.length) {
      const el = (performance.now() - tPhase) / 1000, eta = (el / done) * (qs.length - done);
      console.error(`[${label}] processed ${done}/${qs.length} | elapsed ${Math.floor(el / 60)}m ${Math.round(el % 60)}s | ETA ${Math.floor(eta / 60)}m ${Math.round(eta % 60)}s | RSS ${rss()} MB`);
    }
  }
  return { complete, seconds: Math.round((performance.now() - tPhase) / 1000) };
}
const p30 = await scoreDepth(30, "top-30");
const p50 = p30.complete ? await scoreDepth(50, "top-50") : { complete: false, seconds: 0 };

// ---- rankings and metrics ------------------------------------------------------------------------------
const reranked = (q: Q, depth: number): number[] => {
  const m = load(q);
  const head = q.dense.slice(0, depth).map((x) => ({ idx: x.idx, s: m[sha(all[x.idx].content)] }));
  if (head.some((h) => h.s === undefined)) return q.dense.map((x) => x.idx);
  return [...head.sort((a, b) => b.s! - a.s!).map((h) => h.idx), ...q.dense.slice(depth).map((x) => x.idx)];
};
const firstRank = (order: number[], rel: Set<number>) => { const i = order.findIndex((x) => rel.has(x)); return i >= 0 ? i + 1 : null; };
const ndcg10 = (order: number[], rel: Set<number>) => {
  let dcg = 0; order.slice(0, 10).forEach((x, i) => { if (rel.has(x)) dcg += 1 / Math.log2(i + 2); });
  let idcg = 0; for (let i = 0; i < Math.min(10, rel.size); i++) idcg += 1 / Math.log2(i + 2);
  return idcg ? dcg / idcg : 0;
};
type Sys = "A" | "B" | "C";
const orderOf = (q: Q, s: Sys) => (s === "A" ? q.dense.map((x) => x.idx) : reranked(q, s === "B" ? 30 : 50));
const ranks = new Map<Q, Record<Sys, number | null>>(qs.map((q) => [q, { A: firstRank(orderOf(q, "A"), q.rel), B: firstRank(orderOf(q, "B"), q.rel), C: p50.complete ? firstRank(orderOf(q, "C"), q.rel) : null }]));
const r3 = (x: number) => +x.toFixed(3);
function metrics(sub: Q[], rankOf: (q: Q) => number | null, ndcgOf: (q: Q) => number) {
  if (!sub.length) return null;
  const at = (k: number) => r3(sub.filter((q) => { const r = rankOf(q); return r !== null && r <= k; }).length / sub.length);
  return { n: sub.length, "R@1": at(1), "R@3": at(3), "R@5": at(5), "R@10": at(10), MRR: r3(sub.reduce((s, q) => s + (rankOf(q) ? 1 / rankOf(q)! : 0), 0) / sub.length), "nDCG@10": r3(sub.reduce((s, q) => s + ndcgOf(q), 0) / sub.length) };
}
function versus(sub: Q[], s: Sys) {
  const A = (q: Q) => ranks.get(q)!.A, X = (q: Q) => ranks.get(q)![s];
  const hitA = (q: Q) => A(q) !== null && A(q)! <= 5, hitX = (q: Q) => X(q) !== null && X(q)! <= 5;
  return {
    denseHitsImproved: sub.filter((q) => hitA(q) && X(q)! < A(q)!).length,
    denseHitsUnchanged: sub.filter((q) => hitA(q) && X(q) === A(q)).length,
    denseHitsDamagedRankWorse: sub.filter((q) => hitA(q) && (X(q) === null || X(q)! > A(q)!)).length,
    newMissesAt5: sub.filter((q) => hitA(q) && !hitX(q)).length,
    rankingMissesRecoveredAt5: sub.filter((q) => !hitA(q) && hitX(q)).length,
    denseMissesAt5: sub.filter((q) => !hitA(q)).length,
  };
}
const slices = (sub: Q[]) => ({ all: sub, numeric: sub.filter((q) => q.numeric), contradictionGold: sub.filter((q) => q.goldStance === "CONTRADICTS"), supportGold: sub.filter((q) => q.goldStance === "SUPPORTS"), tableOnlyEvidence: sub.filter((q) => q.tableOnly), cueWording: sub.filter((q) => q.cue) });
function systemReport(sub: Q[]) {
  const out: Record<string, unknown> = {};
  for (const [name, s] of Object.entries(slices(sub))) {
    out[name] = {
      A_dense: metrics(s, (q) => ranks.get(q)!.A, (q) => ndcg10(orderOf(q, "A"), q.rel)),
      B_rerank30: metrics(s, (q) => ranks.get(q)!.B, (q) => ndcg10(orderOf(q, "B"), q.rel)),
      ...(p50.complete ? { C_rerank50: metrics(s, (q) => ranks.get(q)!.C, (q) => ndcg10(orderOf(q, "C"), q.rel)) } : {}),
      ...(s.length ? { B_vs_A: versus(s, "B"), ...(p50.complete ? { C_vs_A: versus(s, "C") } : {}) } : {}),
    };
  }
  return out;
}

// ---- conditional reranking: rerank (B) only when a predicate holds; thresholds from TRAIN only ----------
type Policy = { id: string; deployable: boolean; pred: (q: Q) => boolean };
const trainQ = qs.filter((q) => q.split === "train"), devQ = qs.filter((q) => q.split === "dev");
const condRank = (q: Q, p: Policy) => (p.pred(q) ? ranks.get(q)!.B : ranks.get(q)!.A);
const condOrder = (q: Q, p: Policy) => orderOf(q, p.pred(q) ? "B" : "A");
const quantiles = (xs: number[]) => [0.25, 0.5, 0.75].map((f) => [...xs].sort((a, b) => a - b)[Math.floor(f * xs.length)]);
function fitWeak(key: "margin" | "top1") {
  // Threshold = TRAIN quantile maximising TRAIN MRR; ties → fewer reranked queries.
  let best = { t: -Infinity, mrr: -1, share: 1 };
  for (const t of quantiles(trainQ.map((q) => q[key]))) {
    const p: Policy = { id: "", deployable: true, pred: (q) => q[key] < t };
    const m = metrics(trainQ, (q) => condRank(q, p), () => 0)!.MRR, share = trainQ.filter(p.pred).length / trainQ.length;
    if (m > best.mrr || (m === best.mrr && share < best.share)) best = { t, mrr: m, share };
  }
  return best.t;
}
const tMargin = fitWeak("margin"), tTop1 = fitWeak("top1");
const policies: Policy[] = [
  { id: "no-rerank", deployable: true, pred: () => false },
  { id: "rerank-all", deployable: true, pred: () => true },
  { id: "rerank-numeric-claims", deployable: true, pred: (q) => q.numeric },
  { id: "rerank-cue-wording (negation/comparative/universal)", deployable: true, pred: (q) => q.cue },
  { id: "rerank-gold-contradicted (ORACLE, not deployable)", deployable: false, pred: (q) => q.goldStance === "CONTRADICTS" },
  { id: `rerank-weak-margin (top1−top2 < ${tMargin.toFixed(4)}, fit on train)`, deployable: true, pred: (q) => q.margin < tMargin },
  { id: `rerank-weak-top1 (top1 < ${tTop1.toFixed(4)}, fit on train)`, deployable: true, pred: (q) => q.top1 < tTop1 },
];
const conditional = Object.fromEntries(policies.map((p) => [p.id, { deployable: p.deployable, ...Object.fromEntries((["train", "dev"] as const).map((sp) => { const sub = sp === "train" ? trainQ : devQ; return [sp, { rerankedShare: r3(sub.filter(p.pred).length / sub.length), ...metrics(sub, (q) => condRank(q, p), (q) => ndcg10(condOrder(q, p), q.rel)), newMissesAt5: sub.filter((q) => p.pred(q) && ranks.get(q)!.A !== null && ranks.get(q)!.A! <= 5 && !(ranks.get(q)!.B !== null && ranks.get(q)!.B! <= 5)).length }]; })) }]));

const q = (xs: number[], f: number) => (xs.length ? Math.round([...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(f * xs.length))]) : null);
const out = {
  setup: { retriever: "local bge-base-en-v1.5 dense, section_v1 prose, scope-filtered (stand-in for production Gemini embeddings + hybrid fusion + LLM grader)", reranker: `${ce.id} (local q8 ONNX, max 512 tokens, batches of 8)`, splits: "train+dev (test never loaded)", apiCalls: 0, eligibleAtoms: qs.length },
  runtime: { totalSeconds: Math.round((performance.now() - T0) / 1000), phaseTop30: p30, phaseTop50: p50, importedCheckpointQueries: imported, peakRssMB: rss(),
    latencyMsPerQuery: { dense: { p50: q(qs.map((x) => x.denseMs), 0.5), p95: q(qs.map((x) => x.denseMs), 0.95) }, rerank30: { p50: q(scoreMs["30"], 0.5), p95: q(scoreMs["30"], 0.95), measuredQueries: scoreMs["30"].length }, rerank50: { p50: q(scoreMs["50"], 0.5), p95: q(scoreMs["50"], 0.95), measuredQueries: scoreMs["50"].length } } },
  train: systemReport(trainQ), dev: systemReport(devQ),
  conditional: { note: "thresholds chosen on TRAIN (MRR), applied unchanged to DEV; ORACLE rows use gold labels and are NOT deployable", ...conditional },
  rows: qs.map((x) => ({ claimId: x.claimId, atomId: x.atomId, split: x.split, goldStance: x.goldStance, numeric: x.numeric, cue: x.cue, tableOnly: x.tableOnly, relevantChunks: x.rel.size, margin: r3(x.margin), ...ranks.get(x) })),
};
mkdirSync("eval/results/m5", { recursive: true });
writeFileSync("eval/results/m5/rerank-full-train+dev.json", JSON.stringify(out, null, 1) + "\n");
console.log(JSON.stringify({ runtime: out.runtime, train: (out.train as { all: unknown }).all, dev: (out.dev as { all: unknown }).all }, null, 1));
