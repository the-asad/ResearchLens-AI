/**
 * M5D analyses over RECORDED predictions and the cached LLM responses — zero provider calls:
 *   1. quote-enforcement cost: the LLM's raw label on pairs whose quote failed verbatim verification;
 *   2. two-class view (SUPPORTS vs CONTRADICTS), since QUALIFIES / NEUTRAL have 1–3 dev examples;
 *   3. simulated cascade: rules decide when decisive, otherwise the LLM (calls saved, quality).
 *   npx tsx scripts/claims/stance/cascade-analysis.mts
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { buildPairs } from "./pairs.mjs";
import { toInput, report, macroF1CI, type Pred } from "./eval.mjs";
import { buildStanceInput, LLM_STANCE_PROMPT_VERSION, LLM_STANCE_TASK } from "../../../src/lib/claims/stance-classifiers";
import { classReport } from "../../../src/lib/claims/metrics";

const base = JSON.parse(readFileSync("eval/results/m5/stance-baselines-train+dev.json", "utf8")).results;
const llm = JSON.parse(readFileSync("eval/results/m5/stance-llm-groq-train+dev.json", "utf8"));
const MODEL = llm.model as string;
const out: Record<string, unknown> = {};

for (const split of ["train", "dev"] as const) {
  const pairs = buildPairs([split]).pairs;
  // 1. Raw LLM labels from the cache (same batching as the run: 8 pairs per call, in order).
  const raw = new Map<string, { stance: string; confidence: number; quote: string }>();
  for (let i = 0; i < pairs.length; i += 8) {
    const batch = pairs.slice(i, i + 8);
    const input = buildStanceInput(batch.map(toInput));
    const key = createHash("sha256").update(JSON.stringify([LLM_STANCE_PROMPT_VERSION, MODEL, LLM_STANCE_TASK, input])).digest("hex");
    const f = `eval/cache/stance-llm/${key}.json`;
    if (!existsSync(f)) continue;
    const rows = (JSON.parse(readFileSync(f, "utf8")).json?.results ?? []) as { id: string; stance: string; confidence: number; quote: string }[];
    batch.forEach((p, j) => { const r = rows.find((x) => x.id === `P${j + 1}`); if (r) raw.set(p.pairId, r); });
  }
  const llmPreds = llm.predictions[split] as Pred[];
  const rejected = llmPreds.filter((p) => p.kind === "gold" && p.pred === "NEUTRAL" && raw.get(p.pairId) && raw.get(p.pairId)!.stance !== "NEUTRAL");
  const rawPreds: Pred[] = llmPreds.map((p) => ({ ...p, pred: (raw.get(p.pairId)?.stance ?? p.pred) as Pred["pred"], confidence: raw.get(p.pairId)?.confidence ?? p.confidence }));
  // 2. Two-class view on gold pairs labelled SUPPORTS / CONTRADICTS.
  const twoClass = (ps: Pred[]) => {
    const g = ps.filter((p) => p.kind === "gold" && (p.gold === "SUPPORTS" || p.gold === "CONTRADICTS"));
    const cr = classReport(["SUPPORTS", "CONTRADICTS", "QUALIFIES", "NEUTRAL"] as const, g.map((p) => p.gold), g.map((p) => p.pred));
    return { n: g.length, f1Supports: +cr.perClass.SUPPORTS.f1.toFixed(3), f1Contradicts: +cr.perClass.CONTRADICTS.f1.toFixed(3), macroF1_SX: +((cr.perClass.SUPPORTS.f1 + cr.perClass.CONTRADICTS.f1) / 2).toFixed(3), contradictionRecall: +cr.perClass.CONTRADICTS.recall.toFixed(3), falseSupportOnContradicts: +(g.filter((p) => p.gold === "CONTRADICTS" && p.pred === "SUPPORTS").length / Math.max(1, g.filter((p) => p.gold === "CONTRADICTS").length)).toFixed(3) };
  };
  // 3. Cascade: rules decisive → rules; else LLM.
  const rules = base["rules (stated-precision)"].predictions[split] as Pred[];
  const rulesBy = new Map(rules.map((p) => [p.pairId, p]));
  const cascade: Pred[] = llmPreds.map((p) => { const r = rulesBy.get(p.pairId)!; return r.pred !== "NEUTRAL" ? { ...p, pred: r.pred, confidence: r.confidence } : p; });
  const decidedByRules = llmPreds.filter((p) => rulesBy.get(p.pairId)!.pred !== "NEUTRAL").length;
  const g = (ps: Pred[]) => ps.filter((p) => p.kind === "gold");
  out[split] = {
    quoteEnforcement: {
      goldPairsRejected: rejected.length,
      rawLabelWasCorrect: rejected.filter((p) => raw.get(p.pairId)!.stance === p.gold).length,
      rawLabels: rejected.map((p) => ({ pairId: p.pairId, gold: p.gold, raw: raw.get(p.pairId)!.stance })),
    },
    llmEnforced: { goldOnly: report(g(llmPreds)), twoClass: twoClass(llmPreds) },
    llmRawNoQuoteCheck: { goldOnly: report(g(rawPreds)), twoClass: twoClass(rawPreds), ciGold: macroF1CI(g(rawPreds)) },
    rules: { twoClass: twoClass(rules) },
    lexical: { twoClass: twoClass(base["lexical-overlap"].predictions[split]) },
    relevanceCE: { twoClass: twoClass(base["relevance-ce (bge-v2-m3)"].predictions[split]) },
    cascadeRulesThenLlm: { goldOnly: report(g(cascade)), twoClass: twoClass(cascade), pairsDecidedByRules: decidedByRules, of: llmPreds.length, llmCallsSavedShare: +(decidedByRules / llmPreds.length).toFixed(3) },
  };
}
writeFileSync("eval/results/m5/stance-cascade-analysis-train+dev.json", JSON.stringify(out, null, 1) + "\n");
const d = out.dev as Record<string, Record<string, unknown>>;
console.log(JSON.stringify({ quoteEnforcement: d.quoteEnforcement, twoClass: { rules: d.rules.twoClass, lexical: d.lexical.twoClass, relevanceCE: d.relevanceCE.twoClass, llmEnforced: d.llmEnforced.twoClass, llmRaw: d.llmRawNoQuoteCheck.twoClass, cascade: d.cascadeRulesThenLlm.twoClass }, cascadeShare: d.cascadeRulesThenLlm.llmCallsSavedShare, llmRawGoldMacroF1: (d.llmRawNoQuoteCheck.goldOnly as { macroF1: number }).macroF1, llmRawCI: d.llmRawNoQuoteCheck.ciGold }, null, 1));
