/**
 * Offline stance evaluation (Milestone 5D). TRAIN + DEV only; the test split is never loaded.
 *   npx tsx scripts/claims/stance/eval.mts [--only rules,lexical,relevance-ce] [--llm]
 *
 * Primary metric: stance on GOLD evidence passages (retrieval errors excluded by construction).
 * Secondary slices: + constructed hard negatives (unverified labels), independent-only, numeric, tables.
 * Every threshold is fitted on TRAIN and reported on DEV — and is PROVISIONAL (labels are provisional
 * until the second annotation).
 * Local models run with remote downloads DISABLED (only models already in eval/cache/hf are used).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { env } from "@huggingface/transformers";
import { buildPairs, type StancePair } from "./pairs.mjs";
import { buildAtom } from "../../../src/lib/claims/decomposition";
import { lexicalClassifier, rulesClassifier } from "../../../src/lib/claims/stance-classifiers";
import { assessStances, type StanceClassifier, type StanceInput } from "../../../src/lib/claims/stance";
import { STATED_PRECISION, EXACT } from "../../../src/lib/claims/numeric";
import { classReport, mulberry32 } from "../../../src/lib/claims/metrics";
import { mean, percentile } from "../../../src/lib/rag/eval-metrics";
import type { EvidenceUnit, Stance } from "../../../src/lib/claims/model";

env.allowRemoteModels = false; // never download during evaluation
env.cacheDir = "eval/cache/hf";

export const STANCE_LABELS: readonly Stance[] = ["SUPPORTS", "CONTRADICTS", "QUALIFIES", "NEUTRAL"];

export function toInput(p: StancePair): StanceInput {
  const original = { id: p.claimId, text: p.atomText, projectId: "lab", documentIds: null };
  const atom = buildAtom(original, 0, { proposition: p.atomText, spans: [[0, p.atomText.length]], verbatim: true }, { id: "gold-atom", version: "claimcheck-v1" });
  const evidence: EvidenceUnit = {
    id: p.unit.unitId, chunkId: p.unit.unitId, documentId: p.unit.paper, documentTitle: p.unit.paper, pageStart: p.unit.pageStart, pageEnd: p.unit.pageEnd,
    section: p.unit.section, modality: p.unit.modality, text: p.unit.text, derivation: p.unit.modality === "table" ? "table_model" : "pdf_text", confidence: null,
    retrieval: { rank: 1, score: null, method: "external" }, sourceRole: "unknown", documentKind: "paper",
  };
  return { atom, evidence };
}

export type Pred = { pairId: string; gold: Stance; pred: Stance; confidence: number; rule?: string; latencyMs: number; kind: StancePair["kind"]; origin: string; categories: string[]; modality: string };

export async function predict(clf: StanceClassifier, pairs: StancePair[]): Promise<Pred[]> {
  const out: Pred[] = [];
  for (const p of pairs) {
    const t0 = performance.now();
    const { assessments } = await assessStances(clf, [toInput(p)]);
    const a = assessments[0];
    out.push({ pairId: p.pairId, gold: p.gold, pred: a.stance, confidence: a.confidence, rule: a.meta?.rule, latencyMs: a.meta?.latencyMs ?? performance.now() - t0, kind: p.kind, origin: p.origin, categories: p.categories, modality: p.unit.modality });
  }
  return out;
}

export function report(preds: Pred[]) {
  if (!preds.length) return null;
  const cr = classReport(STANCE_LABELS, preds.map((p) => p.gold), preds.map((p) => p.pred));
  const present = STANCE_LABELS.filter((l) => cr.perClass[l].support > 0);
  const correct = preds.map((p) => (p.pred === p.gold ? 1 : 0));
  // Calibration of the confidence attached to the predicted label (probability it is correct).
  const bins = 5;
  let ece = 0;
  for (let b = 0; b < bins; b++) {
    const lo = b / bins, hi = (b + 1) / bins;
    const ix = preds.map((p, i) => i).filter((i) => preds[i].confidence >= lo && (b === bins - 1 ? preds[i].confidence <= hi : preds[i].confidence < hi));
    if (ix.length) ece += (ix.length / preds.length) * Math.abs(mean(ix.map((i) => correct[i])) - mean(ix.map((i) => preds[i].confidence)));
  }
  return {
    n: preds.length,
    support: Object.fromEntries(STANCE_LABELS.map((l) => [l, cr.perClass[l].support])),
    macroF1: +cr.macroF1.toFixed(3),
    macroF1Classes: cr.classesInMacro,
    balancedAccuracy: +mean(present.map((l) => cr.perClass[l].recall)).toFixed(3),
    accuracy: +mean(correct).toFixed(3),
    perClass: Object.fromEntries(STANCE_LABELS.map((l) => [l, { p: +cr.perClass[l].precision.toFixed(3), r: +cr.perClass[l].recall.toFixed(3), f1: +cr.perClass[l].f1.toFixed(3), n: cr.perClass[l].support }])),
    confusion: cr.confusion,
    abstentionRate: +mean(preds.map((p) => (p.pred === "NEUTRAL" ? 1 : 0))).toFixed(3),
    // Cascade-relevant: how often a classifier commits to a non-neutral label, and how often it is right then.
    decisiveCoverage: +mean(preds.map((p) => (p.pred !== "NEUTRAL" ? 1 : 0))).toFixed(3),
    decisivePrecision: preds.some((p) => p.pred !== "NEUTRAL") ? +mean(preds.filter((p) => p.pred !== "NEUTRAL").map((p) => (p.pred === p.gold ? 1 : 0))).toFixed(3) : null,
    ece: +ece.toFixed(3),
    brier: +mean(preds.map((p, i) => (p.confidence - correct[i]) ** 2)).toFixed(3),
    latencyP50: +percentile(preds.map((p) => p.latencyMs), 50).toFixed(2),
    latencyP95: +percentile(preds.map((p) => p.latencyMs), 95).toFixed(2),
  };
}

/** 95 % bootstrap interval of macro-F1 over pairs (seeded). */
export function macroF1CI(preds: Pred[], samples = 1000, seed = 11) {
  if (!preds.length) return null;
  const rand = mulberry32(seed);
  const vals: number[] = [];
  for (let s = 0; s < samples; s++) {
    const sample = Array.from({ length: preds.length }, () => preds[Math.floor(rand() * preds.length)]);
    vals.push(classReport(STANCE_LABELS, sample.map((p) => p.gold), sample.map((p) => p.pred)).macroF1);
  }
  vals.sort((a, b) => a - b);
  return [+vals[Math.floor(0.025 * samples)].toFixed(3), +vals[Math.floor(0.975 * samples)].toFixed(3)];
}

export function slices(preds: Pred[]) {
  const gold = preds.filter((p) => p.kind === "gold");
  return {
    goldOnly: { ...report(gold), macroF1CI95: macroF1CI(gold) },
    goldPlusConstructedNegatives: report(preds),
    goldIndependentOnly: report(gold.filter((p) => p.origin === "human_authored" || p.origin === "paper_derived")),
    goldNumeric: report(gold.filter((p) => p.categories.includes("numeric"))),
    goldTable: report(gold.filter((p) => p.modality === "table")),
    constructedNegativesOnly: report(preds.filter((p) => p.kind === "constructed_negative")),
  };
}

// ---------------------------------------------------------------------------------------------------
// Relevance cross-encoder baseline (already-downloaded local model; relevance ≠ stance by design)
// ---------------------------------------------------------------------------------------------------
async function relevanceCE(threshold: number | null, train: StancePair[]): Promise<{ clf: StanceClassifier; threshold: number; rssMB: number }> {
  const { RERANKERS } = await import("../../lab/rerankers.mjs");
  const ce = RERANKERS.find((r) => r.id === "bge-reranker-v2-m3")!;
  const rss0 = process.memoryUsage().rss;
  const sig = (x: number) => 1 / (1 + Math.exp(-x));
  const cache = new Map<string, number>();
  const scoreOf = async (atom: string, text: string) => {
    const k = `${atom}\u0000${text}`;
    if (!cache.has(k)) cache.set(k, sig((await ce.score(atom, [text]))[0]));
    return cache.get(k)!;
  };
  const make = (t: number): StanceClassifier => ({
    id: "relevance-ce", version: `bge-reranker-v2-m3@${t}`, kind: "cross-encoder", usesNetwork: false, usesGenerativeModel: false,
    async classify(inputs) {
      const out = [];
      for (const { atom, evidence } of inputs) {
        const t0 = performance.now();
        const s = await scoreOf(atom.proposition, evidence.text);
        out.push(s >= t ? { stance: "SUPPORTS" as const, confidence: s, meta: { rule: "relevance", latencyMs: performance.now() - t0 } } : { stance: "NEUTRAL" as const, confidence: 1 - s, meta: { rule: "relevance", latencyMs: performance.now() - t0 } });
      }
      return out;
    },
  });
  let best = threshold ?? 0.5;
  if (threshold === null) {
    let bestF1 = -1;
    for (let t = 0.05; t <= 0.951; t += 0.05) {
      const f1 = report(await predict(make(t), train))!.macroF1;
      if (f1 > bestF1) { bestF1 = f1; best = +t.toFixed(2); }
    }
  }
  return { clf: make(best), threshold: best, rssMB: Math.round((process.memoryUsage().rss - rss0) / 1e6) };
}

async function fitLexical(train: StancePair[]) {
  let best = 0.5, bestF1 = -1;
  for (let t = 0.3; t <= 0.951; t += 0.05) {
    const f1 = report(await predict(lexicalClassifier(+t.toFixed(2)), train))!.macroF1;
    if (f1 > bestF1) { bestF1 = f1; best = +t.toFixed(2); }
  }
  return best;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { values } = parseArgs({ options: { only: { type: "string" } } });
  const want = (id: string) => !values.only || values.only.split(",").includes(id);
  const train = buildPairs(["train"]).pairs;
  const dev = buildPairs(["dev"]).pairs;
  const results: Record<string, unknown> = {};
  const run = async (name: string, clf: StanceClassifier, extra: Record<string, unknown> = {}) => {
    const [pt, pd] = [await predict(clf, train), await predict(clf, dev)];
    results[name] = { classifier: `${clf.id}@${clf.version}`, kind: clf.kind, usesNetwork: clf.usesNetwork, ...extra, train: slices(pt), dev: slices(pd), predictions: { train: pt.map(stripCategories), dev: pd.map(stripCategories) } };
    const d = (results[name] as { dev: ReturnType<typeof slices> }).dev;
    console.log(`${name.padEnd(28)} dev gold macroF1 ${d.goldOnly.macroF1} ${JSON.stringify(d.goldOnly.macroF1CI95)} balAcc ${d.goldOnly.balancedAccuracy} | +neg macroF1 ${d.goldPlusConstructedNegatives?.macroF1} | X recall ${d.goldOnly.perClass?.CONTRADICTS.r} | abstain ${d.goldOnly.abstentionRate} | ECE ${d.goldOnly.ece} | p95 ${d.goldOnly.latencyP95}ms`);
  };
  if (want("always-supports")) await run("always-supports (floor)", { id: "always-supports", version: "1", kind: "baseline", usesNetwork: false, usesGenerativeModel: false, classify: async (xs) => xs.map(() => ({ stance: "SUPPORTS" as const, confidence: 1 })) });
  if (want("rules")) {
    await run("rules (stated-precision)", rulesClassifier({ policy: STATED_PRECISION, minAnchorCoverage: 0.5 }), { provisional: { minAnchorCoverage: 0.5 } });
    await run("rules (exact)", rulesClassifier({ policy: EXACT, minAnchorCoverage: 0.5 }), { provisional: { minAnchorCoverage: 0.5 } });
  }
  if (want("lexical")) {
    const t = await fitLexical(train);
    await run("lexical-overlap", lexicalClassifier(t), { provisional: { thresholdFittedOnTrain: t } });
  }
  if (want("relevance-ce")) {
    const { clf, threshold, rssMB } = await relevanceCE(null, train);
    await run("relevance-ce (bge-v2-m3)", clf, { provisional: { thresholdFittedOnTrain: threshold }, modelRssDeltaMB: rssMB, license: "Apache-2.0", sizeMB: 571 });
  }
  mkdirSync("eval/results/m5", { recursive: true });
  writeFileSync("eval/results/m5/stance-baselines-train+dev.json", JSON.stringify({ splits: "train+dev (test never loaded)", note: "labels provisional; thresholds fitted on train, PROVISIONAL", results }, null, 1) + "\n");
}

/** Results files keep ids, labels and timings only (categories are derivable from the dataset). */
function stripCategories<T extends { categories?: unknown }>(p: T) {
  const out: Partial<T> = { ...p };
  delete out.categories;
  return out;
}
