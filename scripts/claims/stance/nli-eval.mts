/**
 * Baseline D — local NLI stance classification (Milestone 5D). TRAIN + DEV gold pairs and constructed
 * negatives only; the test split is never loaded. Local ONNX only (remote downloads disabled), 0 API calls.
 *   npx tsx scripts/claims/stance/nli-eval.mts --model MoritzLaurer/DeBERTa-v3-large-mnli-fever-anli-ling-wanli
 *
 * Two premise modes (whole passage; top-3 claim-matching sentences, deciding sentence = verbatim quote).
 * The abstention threshold (minConfidence) is chosen on TRAIN (gold + constructed negatives, 4-class
 * macro-F1) from a fixed grid and then applied unchanged to DEV. PROVISIONAL: labels are single-annotated.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { nliClassifier, type NliConfig } from "../../../src/lib/claims/stance-classifiers";
import { twoClassOf as twoClass } from "./two-class.mjs";
import { buildPairs } from "./pairs.mjs";
import { predict, report, slices, type Pred } from "./eval.mjs";
import { localNli } from "./nli-local.mjs";

const { values } = parseArgs({ options: { model: { type: "string" } } });
const MODEL = values.model!;
if (!MODEL || !existsSync(`eval/cache/hf/${MODEL}/onnx/model_quantized.onnx`)) {
  console.log(JSON.stringify({ blocked: `model ${MODEL} not in eval/cache/hf (approved download missing)` }));
  process.exit(0);
}
const GRID = [0.5, 0.6, 0.7, 0.8, 0.9];
const train = buildPairs(["train"]).pairs;
const dev = buildPairs(["dev"]).pairs;
const { score, rssDeltaMB, loadMs } = await localNli(MODEL);

/** predict() in chunks of 10 with a progress line (pairs, elapsed, ETA, RSS). */
const T0 = performance.now();
async function run(clf: ReturnType<typeof nliClassifier>, ps: typeof train, label: string, quiet = false) {
  const out: Pred[] = [];
  for (let i = 0; i < ps.length; i += 10) {
    out.push(...(await predict(clf, ps.slice(i, i + 10))));
    if (!quiet) {
      const el = (performance.now() - T0) / 1000, done = out.length;
      console.error(`${label} processed ${done}/${ps.length} | elapsed ${Math.floor(el / 60)}m ${Math.round(el % 60)}s | RSS ${Math.round(process.memoryUsage().rss / 1e6)} MB`);
    }
  }
  return out;
}
const pct = (xs: number[], q: number) => { const s = [...xs].sort((a, b) => a - b); return Math.round(s[Math.min(s.length - 1, Math.floor(q * s.length))] ?? 0); };

const results: Record<string, unknown> = {};
for (const mode of ["passage", "sentences"] as const) {
  // Run once at the lowest threshold to measure latency on uncached inference; other thresholds reuse scores.
  const cfg = (t: number): NliConfig => ({ id: `nli-${MODEL.split("/")[1]}`, version: "nli-v1", mode, topSentences: 3, minConfidence: t });
  const first = { train: await run(nliClassifier(score, cfg(GRID[0])), train, `[${mode}] train`), dev: await run(nliClassifier(score, cfg(GRID[0])), dev, `[${mode}] dev`) };
  const latency = [...first.train, ...first.dev].map((p) => p.latencyMs);
  const grid: { t: number; trainF1: number; trainF1Gold: number }[] = [];
  const byT = new Map<number, { train: Pred[]; dev: Pred[] }>([[GRID[0], first]]);
  for (const t of GRID) {
    const r = byT.get(t) ?? { train: await run(nliClassifier(score, cfg(t)), train, "", true), dev: await run(nliClassifier(score, cfg(t)), dev, "", true) };
    byT.set(t, r);
    grid.push({ t, trainF1: report(r.train)!.macroF1, trainF1Gold: report(r.train.filter((p) => p.kind === "gold"))!.macroF1 });
  }
  const chosen = grid.reduce((a, b) => (b.trainF1 > a.trainF1 ? b : a));
  const r = byT.get(chosen.t)!;
  results[mode] = {
    thresholdGridOnTrain: grid, chosenThreshold: chosen.t,
    latencyMsPerPair: { p50: pct(latency, 0.5), p95: pct(latency, 0.95) },
    train: { ...slices(r.train), twoClass: twoClass(r.train) },
    dev: { ...slices(r.dev), twoClass: twoClass(r.dev) },
    devTwoClassAtEveryThreshold: Object.fromEntries(GRID.map((t) => [t, twoClass(byT.get(t)!.dev)])),
    predictions: { train: r.train.map(strip), dev: r.dev.map(strip) },
  };
}
const out = { model: MODEL, quantization: "q8 (ONNX)", runtime: "onnxruntime-node CPU via @huggingface/transformers", splits: "train+dev (test never loaded)", apiCalls: 0, loadMs, rssDeltaMB, rssPeakProcessMB: Math.round(process.memoryUsage().rss / 1e6), results };
mkdirSync("eval/results/m5", { recursive: true });
const file = `eval/results/m5/stance-nli-${MODEL.replace(/\//g, "_")}-train+dev.json`;
writeFileSync(file, JSON.stringify(out, null, 1) + "\n");
type R = { chosenThreshold: number; latencyMsPerPair: unknown; dev: { goldOnly: { macroF1: number; macroF1CI95: unknown; perClass: unknown; ece: number; brier: number; decisiveCoverage?: number; decisivePrecision?: number }; goldPlusConstructedNegatives: { macroF1: number }; twoClass: unknown }; train: { goldOnly: { macroF1: number }; twoClass: unknown } };
console.log(JSON.stringify({ file, loadMs, rssLoadDeltaMB: out.rssDeltaMB, rssProcessMB: out.rssPeakProcessMB, ...Object.fromEntries(Object.entries(results as Record<string, R>).map(([m, x]) => [m, { t: x.chosenThreshold, latency: x.latencyMsPerPair, devGold: { f1: x.dev.goldOnly.macroF1, ci: x.dev.goldOnly.macroF1CI95, ece: x.dev.goldOnly.ece, brier: x.dev.goldOnly.brier, cov: x.dev.goldOnly.decisiveCoverage, prec: x.dev.goldOnly.decisivePrecision }, devWithNeg: x.dev.goldPlusConstructedNegatives.macroF1, devTwoClass: x.dev.twoClass, trainGold: x.train.goldOnly.macroF1, trainTwoClass: x.train.twoClass }])) }, null, 1));


function strip(p: Pred) { const o: Partial<Pred> = { ...p }; delete o.categories; return o; }
