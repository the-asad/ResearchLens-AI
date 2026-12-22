/**
 * M5D stance comparison across every measured classifier, from STORED predictions only (no model, no API).
 * DEV gold pairs (+ constructed negatives for the topical slice); test never loaded.
 *   npx tsx scripts/claims/stance/compare.mts
 * Slices (explicit criteria): numeric (atom states a quantity), negation (atom or its best-matching passage
 * sentence negated), qualifiers (gold QUALIFIES, conditional, or universal claim), comparison (comparative),
 * table (table evidence), topical negatives (constructed same-paper negatives: false-SUPPORTS rate).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { buildPairs, type StancePair } from "./pairs.mjs";
import { report, type Pred } from "./eval.mjs";
import { twoClassOf } from "./two-class.mjs";
import { analyzeClaim, qualifiersOf } from "../../../src/lib/claims/taxonomy";
import { bestSentence } from "../../../src/lib/claims/stance-classifiers";

const NLI = "eval/results/m5/stance-nli-MoritzLaurer_DeBERTa-v3-large-mnli-fever-anli-ling-wanli-train+dev.json";
const base = JSON.parse(readFileSync("eval/results/m5/stance-baselines-train+dev.json", "utf8")).results;
const llm = JSON.parse(readFileSync("eval/results/m5/stance-llm-groq-train+dev.json", "utf8"));
const nli = JSON.parse(readFileSync(NLI, "utf8"));
const pairs = new Map<string, StancePair>(buildPairs(["dev"]).pairs.map((p) => [p.pairId, p]));

type Sys = { name: string; preds: Pred[]; latency?: { p50: number; p95: number }; ramMB: string; apiCallsPerPair: string; cost: string; local: string };
const sys: Sys[] = [
  { name: "rules (numeric+negation)", preds: base["rules (stated-precision)"].predictions.dev, ramMB: "~0", apiCallsPerPair: "0", cost: "0", local: "deterministic, local" },
  { name: "lexical overlap", preds: base["lexical-overlap"].predictions.dev, ramMB: "~0", apiCallsPerPair: "0", cost: "0", local: "deterministic, local" },
  { name: "relevance CE (bge-reranker-v2-m3)", preds: base["relevance-ce (bge-v2-m3)"].predictions.dev, ramMB: `+${base["relevance-ce (bge-v2-m3)"].modelRssDeltaMB}`, apiCallsPerPair: "0", cost: "0", local: "deterministic, local (571 MB)" },
  { name: "NLI DeBERTa-v3-large, whole passage", preds: nli.results.passage.predictions.dev, latency: nli.results.passage.latencyMsPerPair, ramMB: `+${nli.rssDeltaMB} (process ~1.3 GB)`, apiCallsPerPair: "0", cost: "0", local: "deterministic, local (643 MB, MIT)" },
  { name: "NLI DeBERTa-v3-large, top-3 sentences", preds: nli.results.sentences.predictions.dev, latency: nli.results.sentences.latencyMsPerPair, ramMB: `+${nli.rssDeltaMB} (process ~1.3 GB)`, apiCallsPerPair: "0", cost: "0", local: "deterministic, local (643 MB, MIT)" },
  { name: "structured LLM (Groq gpt-oss-20b), quotes enforced", preds: llm.predictions.dev, ramMB: "~0 local", apiCallsPerPair: "1/8 (batched)", cost: "≈490 in + 125 out tokens/pair; free tier", local: "remote; temperature 0, not guaranteed deterministic" },
];

const enrich = (ps: Pred[]) => ps.map((p) => ({ ...p, pair: pairs.get(p.pairId)! })).filter((p) => p.pair);
const slice = (ps: ReturnType<typeof enrich>, f: (p: StancePair) => boolean) => {
  const s = ps.filter((p) => p.kind === "gold" && f(p.pair));
  return s.length ? { n: s.length, accuracy: +(s.filter((p) => p.pred === p.gold).length / s.length).toFixed(2) } : null;
};
const q = (xs: number[], f: number) => { const s = [...xs].sort((a, b) => a - b); return Math.round(s[Math.min(s.length - 1, Math.floor(f * s.length))] ?? 0); };
const rows = sys.map((s) => {
  const ps = enrich(s.preds);
  const gold = ps.filter((p) => p.kind === "gold");
  const r = report(gold)!;
  const neg = ps.filter((p) => p.kind === "constructed_negative");
  const pc = r.perClass as Record<string, { p: number; r: number; f1: number; n: number }>;
  return {
    system: s.name,
    macroF1_4class: r.macroF1, twoClass: twoClassOf(ps),
    SUPPORTS: pc.SUPPORTS, CONTRADICTS: pc.CONTRADICTS,
    confusion: r.confusion,
    slices: {
      numeric: slice(ps, (p) => analyzeClaim(p.atomText).quantities.length > 0),
      negation: slice(ps, (p) => qualifiersOf(p.atomText).negations.length > 0 || qualifiersOf(bestSentence(p.atomText, p.unit.text).sentence).negations.length > 0),
      qualifiers: slice(ps, (p) => p.gold === "QUALIFIES" || p.categories.includes("conditional") || analyzeClaim(p.atomText).attributes.includes("UNIVERSAL")),
      comparison: slice(ps, (p) => p.categories.includes("comparative") || analyzeClaim(p.atomText).attributes.includes("COMPARATIVE")),
      table: slice(ps, (p) => p.unit.modality === "table"),
      topicalNegatives: { n: neg.length, falseSupportRate: +(neg.filter((p) => p.pred === "SUPPORTS").length / Math.max(1, neg.length)).toFixed(2) },
    },
    latencyMsPerPair: s.latency ?? { p50: q(gold.map((p) => p.latencyMs), 0.5), p95: q(gold.map((p) => p.latencyMs), 0.95) }, // NLI: measured on the uncached first pass (stored predictions reuse cached scores)
    ramMB: s.ramMB, apiCallsPerPair: s.apiCallsPerPair, cost: s.cost, deterministicLocal: s.local,
  };
});
writeFileSync("eval/results/m5/stance-comparison-dev.json", JSON.stringify({ split: "dev (test never loaded)", source: "stored predictions; 0 model/API calls", rows }, null, 1) + "\n");
for (const r of rows) console.log(`${r.system.padEnd(52)} F1₄ ${r.macroF1_4class.toFixed(3)} | S-X F1 ${r.twoClass.macroF1_SX.toFixed(2)} | X-rec ${r.twoClass.contradictionRecall.toFixed(2)} | falseSup(X) ${r.twoClass.falseSupportOnContradicts.toFixed(2)} | S p/r ${r.SUPPORTS.p.toFixed(2)}/${r.SUPPORTS.r.toFixed(2)} | X p/r ${r.CONTRADICTS.p.toFixed(2)}/${r.CONTRADICTS.r.toFixed(2)} | p50/p95 ${r.latencyMsPerPair.p50}/${r.latencyMsPerPair.p95} | ${JSON.stringify(r.slices)}`);
