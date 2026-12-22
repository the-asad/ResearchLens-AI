/**
 * NLI smoke test (M5D): label mapping, latency, RAM, stability on a handful of invented sanity cases and
 * TRAIN/DEV gold pairs (test never loaded). Local ONNX only, 0 API calls.
 *   npx tsx scripts/claims/stance/nli-smoke.mts --model MoritzLaurer/DeBERTa-v3-large-mnli-fever-anli-ling-wanli
 */
import { parseArgs } from "node:util";
import { buildPairs } from "./pairs.mjs";
import { localNli } from "./nli-local.mjs";
import { bestSentence } from "../../../src/lib/claims/stance-classifiers";

const { values } = parseArgs({ options: { model: { type: "string" } } });
const { score, loadMs, rssDeltaMB } = await localNli(values.model!);
const top = (r: { entailment: number; contradiction: number; neutral: number }) => (Object.entries(r).sort((a, b) => b[1] - a[1])[0][0]);
// Invented sanity cases (not from the benchmark): expected label known by construction.
const sanity = [
  { kind: "entailment", p: "Model Z reaches 91.2 accuracy on the Foo benchmark.", h: "Model Z reaches 91.2 accuracy on Foo." , want: "entailment" },
  { kind: "negation", p: "Model Z does not use dropout during training.", h: "Model Z uses dropout during training.", want: "contradiction" },
  { kind: "numeric-contradiction", p: "Model Z reaches 71.0 accuracy on the Foo benchmark.", h: "Model Z reaches 91.0 accuracy on the Foo benchmark.", want: "contradiction" },
  { kind: "comparison-direction", p: "Model Z trains three times slower than Model Y.", h: "Model Z trains faster than Model Y.", want: "contradiction" },
  { kind: "topical-neutral", p: "Model Z was trained on eight GPUs for three days.", h: "Model Z reaches 91.0 accuracy on the Foo benchmark.", want: "neutral" },
];
const lat: number[] = [];
const rows: unknown[] = [];
for (const s of sanity) {
  const t0 = performance.now(); const r = await score(s.p, s.h); lat.push(performance.now() - t0);
  rows.push({ kind: s.kind, want: s.want, got: top(r), ok: top(r) === s.want, e: +r.entailment.toFixed(3), c: +r.contradiction.toFixed(3), n: +r.neutral.toFixed(3) });
}
// Real TRAIN/DEV gold pairs: 2 SUPPORTS, 2 CONTRADICTS, 1 constructed negative; premise = best-matching sentence.
const ps = [...buildPairs(["train"]).pairs, ...buildPairs(["dev"]).pairs];
const pick = [...ps.filter((p) => p.kind === "gold" && p.gold === "SUPPORTS").slice(0, 2), ...ps.filter((p) => p.kind === "gold" && p.gold === "CONTRADICTS").slice(0, 2), ...ps.filter((p) => p.kind === "constructed_negative").slice(0, 1)];
for (const p of pick) {
  const prem = bestSentence(p.atomText, p.unit.text).sentence;
  const t0 = performance.now(); const r = await score(prem, p.atomText); lat.push(performance.now() - t0);
  rows.push({ pair: p.pairId, gold: p.gold, got: top(r), e: +r.entailment.toFixed(3), c: +r.contradiction.toFixed(3), n: +r.neutral.toFixed(3), atom: p.atomText.slice(0, 80), premise: prem.slice(0, 120) });
}
// Stability: same input twice → identical scores; full-passage (long) latency.
const a = await score(sanity[1].p + " ", sanity[1].h), b = await score(sanity[1].p + " ", sanity[1].h);
const t0 = performance.now(); await score(pick[0].unit.text, pick[0].atomText); const longMs = performance.now() - t0;
console.log(JSON.stringify({ loadMs, rssLoadDeltaMB: rssDeltaMB, rssProcessMB: Math.round(process.memoryUsage().rss / 1e6), latencyMsShortPair: lat.map(Math.round), latencyMsFullPassage: Math.round(longMs), passageChars: pick[0].unit.text.length, deterministic: JSON.stringify(a) === JSON.stringify(b), rows }, null, 1));
