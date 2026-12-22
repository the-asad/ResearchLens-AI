/**
 * Milestone 5D — local NLI as (a) a paired-consistency safeguard and (b) a cheap first stage, measured
 * against the CACHED structured-LLM predictions (0 new API calls). TRAIN + DEV only; test never loaded.
 *
 * Paired consistency: a passage must not support both an atom and its negation. The negated atom is made
 * by the deterministic PROBES.negate edit (coverage reported; atoms it cannot negate are skipped).
 *   - NLI self-consistency: how often the NLI classifier labels a passage SUPPORTS for both.
 *   - LLM dataset-internal conflicts (0 new calls): one passage labelled SUPPORTS for two claims of the same
 *     root group whose gold verdicts are opposite (SUPPORTED vs CONTRADICTED) — e.g. "learned" vs "fixed"
 *     positional encodings. Asking the LLM about generated negations would need new calls (not made).
 *   - Policies (src/lib/claims/consistency.ts): an LLM SUPPORTS flagged by the NLI checker
 *     (contradiction(atom) ≥ t or entailment(negated atom) ≥ t) is handled as inconsistent / abstain /
 *     downgrade / request-more-evidence. t: grid, picked on TRAIN, every point reported for DEV. PROVISIONAL.
 * NLI-first cascade: NLI decides when its non-neutral probability ≥ t, else the (cached) LLM decides.
 *   npx tsx scripts/claims/stance/nli-hybrid.mts --model MoritzLaurer/DeBERTa-v3-large-mnli-fever-anli-ling-wanli
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { coverage, sentencesOf } from "../../../src/lib/claims/stance-classifiers";
import type { Stance } from "../../../src/lib/claims/model";
import { buildPairs, type StancePair } from "./pairs.mjs";
import { report, type Pred } from "./eval.mjs";
import { localNli } from "./nli-local.mjs";
import { PROBES } from "./paraphrase-nli.mjs";
import { twoClassOf } from "./two-class.mjs";
import { applyConsistency, type ConsistencyPolicy } from "../../../src/lib/claims/consistency";
import { loadClaimcheck } from "../load.mjs";
import { groupsOf } from "../../../src/lib/claims/freeze";

const { values } = parseArgs({ options: { model: { type: "string" } } });
const MODEL = values.model!;
const nliFile = `eval/results/m5/stance-nli-${MODEL.replace(/\//g, "_")}-train+dev.json`;
const nliRes = JSON.parse(readFileSync(nliFile, "utf8"));
// Use the premise mode with the better TRAIN result (dev never used for this choice).
const mode = (["passage", "sentences"] as const).reduce((a, b) => (nliRes.results[b].train.goldPlusConstructedNegatives.macroF1 > nliRes.results[a].train.goldPlusConstructedNegatives.macroF1 ? b : a));
const nliT: number = nliRes.results[mode].chosenThreshold;
const llm = JSON.parse(readFileSync("eval/results/m5/stance-llm-groq-train+dev.json", "utf8"));
const { score } = await localNli(MODEL);
const negate = PROBES.find((p) => p.id === "negate")!.edit;

/** Max entailment / contradiction over the premise windows (same windows as the NLI classifier). */
async function nliMax(atom: string, text: string) {
  const ws = mode === "passage" ? [text] : sentencesOf(text).map((s) => ({ s, c: coverage(atom, s) })).sort((a, b) => b.c - a.c).slice(0, 3).map((x) => x.s);
  let e = 0, c = 0;
  for (const w of ws.length ? ws : [text]) { const r = await score(w, atom); e = Math.max(e, r.entailment); c = Math.max(c, r.contradiction); }
  return { e, c };
}
const nliLabel = (s: { e: number; c: number }, t: number): { stance: Stance; p: number } =>
  s.e >= s.c && s.e >= t ? { stance: "SUPPORTS", p: s.e } : s.c > s.e && s.c >= t ? { stance: "CONTRADICTS", p: s.c } : { stance: "NEUTRAL", p: 1 - Math.max(s.e, s.c) };

type Row = { p: StancePair; llm: { pred: Stance; confidence: number }; atom: { e: number; c: number }; neg: { e: number; c: number } | null };
async function rows(split: "train" | "dev"): Promise<Row[]> {
  const ps = buildPairs([split]).pairs;
  const lp = new Map<string, { pred: Stance; confidence: number }>((llm.predictions[split] as { pairId: string; pred: Stance; confidence: number }[]).map((x) => [x.pairId, x]));
  const out: Row[] = [];
  for (const p of ps) {
    const n = negate(p.atomText);
    out.push({ p, llm: lp.get(p.pairId)!, atom: await nliMax(p.atomText, p.unit.text), neg: n && n !== p.atomText ? await nliMax(n, p.unit.text) : null });
  }
  return out;
}
const asPred = (r: Row, pred: Stance, confidence: number): Pred => ({ pairId: r.p.pairId, gold: r.p.gold, pred, confidence, latencyMs: 0, kind: r.p.kind, origin: r.p.origin, categories: r.p.categories, modality: r.p.unit.modality });
const summarize = (ps: Pred[]) => ({ goldMacroF1: report(ps.filter((p) => p.kind === "gold"))!.macroF1, withNegativesMacroF1: report(ps)!.macroF1, twoClass: twoClassOf(ps), supportsOnNegatives: ps.filter((p) => p.kind === "constructed_negative" && p.pred === "SUPPORTS").length, negatives: ps.filter((p) => p.kind === "constructed_negative").length });

const POLICIES: ConsistencyPolicy[] = ["inconsistent", "abstain", "downgrade", "request-more-evidence"];
/** Apply a policy to every LLM judgement with the NLI checker as the paired-consistency signal. */
const withPolicy = (rs: Row[], t: number, policy: ConsistencyPolicy) => rs.map((r) => {
  const o = applyConsistency({ stance: r.llm.pred, confidence: r.llm.confidence }, { contradictionOfAtom: r.atom.c, entailmentOfNegation: r.neg?.e }, policy, { threshold: t, downgradeFactor: 0.5 });
  // Passage-level metrics: a non-decisive outcome counts as NEUTRAL (the matrix would not use it as support).
  return { pred: asPred(r, o.decisive ? o.stance : "NEUTRAL", o.consistency !== "INCONSISTENT" ? r.llm.confidence : o.decisive ? o.confidence : 0.5), flagged: o.consistency === "INCONSISTENT", needsMoreEvidence: o.needsMoreEvidence };
});
const veto = (rs: Row[], t: number) => withPolicy(rs, t, "abstain").map((x) => ({ pred: x.pred, vetoed: x.flagged }));
const calib = (ps: Pred[]) => { const r = report(ps.filter((p) => p.kind === "gold"))!; return { ece: r.ece, brier: r.brier }; };
const cascade = (rs: Row[], t: number) => rs.map((r) => { const n = nliLabel(r.atom, t); return n.stance !== "NEUTRAL" ? { pred: asPred(r, n.stance, n.p), byNli: true } : { pred: asPred(r, r.llm.pred, r.llm.confidence), byNli: false }; });

const claimsTD = loadClaimcheck(["train", "dev"]);
const verdictOf = new Map(claimsTD.map((c) => [c.id, c.verdict as string]));
// Root groups never cross splits (the split is assigned per root group), so train+dev claims suffice.
const groups = groupsOf(claimsTD);
const rootOf = (id: string) => (groups.get(id) ?? [id]).slice().sort().join("+");
const data = { train: await rows("train"), dev: await rows("dev") };
const GRID = [0.5, 0.6, 0.7, 0.8, 0.9, 0.95];
const out: Record<string, unknown> = { model: MODEL, nliMode: mode, nliThreshold: nliT, splits: "train+dev (test never loaded)", newApiCalls: 0 };

for (const split of ["train", "dev"] as const) {
  const rs = data[split];
  const negatable = rs.filter((r) => r.neg);
  // NLI self-consistency at its own threshold.
  const both = negatable.filter((r) => nliLabel(r.atom, nliT).stance === "SUPPORTS" && nliLabel(r.neg!, nliT).stance === "SUPPORTS");
  const flips = negatable.filter((r) => nliLabel(r.atom, nliT).stance === "SUPPORTS" && nliLabel(r.neg!, nliT).stance === "CONTRADICTS");
  // LLM dataset-internal conflicts: same passage, same root group, opposite gold claim verdicts, LLM SUPPORTS both.
  const byKey = new Map<string, Row[]>();
  for (const r of rs) { const k = `${r.p.unit.unitId}|${rootOf(r.p.claimId)}`; byKey.set(k, [...(byKey.get(k) ?? []), r]); }
  const opposite = [...byKey.values()].filter((g) => g.some((r) => verdictOf.get(r.p.claimId) === "SUPPORTED") && g.some((r) => verdictOf.get(r.p.claimId) === "CONTRADICTED"));
  const conflicts = opposite;
  const llmBothSupportsGroups = opposite.filter((g) => g.some((r) => verdictOf.get(r.p.claimId) === "SUPPORTED" && r.llm.pred === "SUPPORTS") && g.some((r) => verdictOf.get(r.p.claimId) === "CONTRADICTED" && r.llm.pred === "SUPPORTS"));
  const llmBothSupports = llmBothSupportsGroups;
  const nliCatches = llmBothSupportsGroups.filter((g) => g.filter((r) => verdictOf.get(r.p.claimId) === "CONTRADICTED" && r.llm.pred === "SUPPORTS").every((r) => r.atom.c >= nliT || (r.neg?.e ?? 0) >= nliT)).length;
  out[split] = {
    pairs: rs.length,
    negationProbeCoverage: { negatable: negatable.length, of: rs.length },
    nliSelfConsistency: { supportsBothAtomAndNegation: both.length, supportsAtomContradictsNegation: flips.length, nliSupportsOnNegatable: negatable.filter((r) => nliLabel(r.atom, nliT).stance === "SUPPORTS").length, examples: both.slice(0, 4).map((r) => ({ claimId: r.p.claimId, atom: r.p.atomText, negated: negate(r.p.atomText), e: +r.atom.e.toFixed(3), eNeg: +r.neg!.e.toFixed(3) })) },
    llmUnitConflicts: { passagesShowingOppositeClaimsOfOneGroup: conflicts.length, llmSupportsBoth: llmBothSupports.length, caughtByNliCheckerAtNliThreshold: nliCatches, examples: llmBothSupportsGroups.slice(0, 3).map((g) => g.map((r) => ({ claimId: r.p.claimId, verdict: verdictOf.get(r.p.claimId), llm: r.llm.pred, conf: r.llm.confidence, nliC: +r.atom.c.toFixed(2), nliNegE: r.neg ? +r.neg.e.toFixed(2) : null, atom: r.p.atomText.slice(0, 90) }))) },
    policiesAtEveryThreshold: Object.fromEntries(GRID.map((t) => [t, Object.fromEntries(POLICIES.map((pol) => { const v = withPolicy(rs, t, pol); const ps = v.map((x) => x.pred); return [pol, { ...summarize(ps), ...calib(ps), flagged: v.filter((x) => x.flagged).length, flaggedTrueSupports: v.filter((x, i) => x.flagged && rs[i].p.gold === "SUPPORTS").length, flaggedNonSupports: v.filter((x, i) => x.flagged && rs[i].p.gold !== "SUPPORTS").length, moreEvidenceRequests: v.filter((x) => x.needsMoreEvidence).length }]; }))])),
    llmAlone: summarize(rs.map((r) => asPred(r, r.llm.pred, r.llm.confidence))),
    nliAlone: summarize(rs.map((r) => { const n = nliLabel(r.atom, nliT); return asPred(r, n.stance, n.p); })),
    vetoGrid: Object.fromEntries(GRID.map((t) => { const v = veto(rs, t); return [t, { ...summarize(v.map((x) => x.pred)), vetoed: v.filter((x) => x.vetoed).length, vetoedCorrectSupports: v.filter((x, i) => x.vetoed && rs[i].p.gold === "SUPPORTS").length, vetoedFalseSupports: v.filter((x, i) => x.vetoed && rs[i].p.gold !== "SUPPORTS").length }]; })),
    cascadeGrid: Object.fromEntries(GRID.map((t) => { const c = cascade(rs, t); return [t, { ...summarize(c.map((x) => x.pred)), decidedByNli: c.filter((x) => x.byNli).length, llmPairsSavedShare: +(c.filter((x) => x.byNli).length / rs.length).toFixed(3) }]; })),
  };
}
// Thresholds for the safeguard / cascade are chosen on TRAIN (gold + negatives macro-F1) and reported on DEV.
type G = Record<string, { withNegativesMacroF1: number }>;
const pick = (g: G) => Number(Object.entries(g).reduce((a, b) => (b[1].withNegativesMacroF1 > a[1].withNegativesMacroF1 ? b : a))[0]);
const tr = out.train as { vetoGrid: G; cascadeGrid: G }, dv = out.dev as { vetoGrid: Record<string, unknown>; cascadeGrid: Record<string, unknown>; llmAlone: unknown; nliAlone: unknown };
out.chosenOnTrain = { vetoThreshold: pick(tr.vetoGrid), cascadeThreshold: pick(tr.cascadeGrid), note: "PROVISIONAL — single-annotated labels, unverified negatives" };
const ch = out.chosenOnTrain as { vetoThreshold: number; cascadeThreshold: number };
mkdirSync("eval/results/m5", { recursive: true });
writeFileSync("eval/results/m5/stance-nli-hybrid-train+dev.json", JSON.stringify(out, null, 1) + "\n");
const pol = (out.dev as { policiesAtEveryThreshold: Record<string, unknown> }).policiesAtEveryThreshold[ch.vetoThreshold];
console.log(JSON.stringify({ mode, nliT, chosen: ch, devPoliciesAtChosen: pol, train: { consistency: (out.train as { nliSelfConsistency: unknown }).nliSelfConsistency, llmConflicts: (out.train as { llmUnitConflicts: unknown }).llmUnitConflicts }, dev: { coverage: (out.dev as { negationProbeCoverage: unknown }).negationProbeCoverage, consistency: (out.dev as { nliSelfConsistency: unknown }).nliSelfConsistency, llmConflicts: (out.dev as { llmUnitConflicts: unknown }).llmUnitConflicts, llmAlone: dv.llmAlone, nliAlone: dv.nliAlone, vetoAtChosen: dv.vetoGrid[ch.vetoThreshold], cascadeAtChosen: dv.cascadeGrid[ch.cascadeThreshold] } }, null, 1));
