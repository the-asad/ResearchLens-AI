/** Two-class (SUPPORTS vs CONTRADICTS) view over gold pairs — the only classes with enough data. */
import { classReport } from "../../../src/lib/claims/metrics";
import { STANCE_LABELS, type Pred } from "./eval.mjs";
export function twoClassOf(ps: Pred[]) {
  const g = ps.filter((p) => p.kind === "gold" && (p.gold === "SUPPORTS" || p.gold === "CONTRADICTS"));
  const cr = classReport(STANCE_LABELS, g.map((p) => p.gold), g.map((p) => p.pred));
  const nx = g.filter((p) => p.gold === "CONTRADICTS").length;
  return { n: g.length, macroF1_SX: +((cr.perClass.SUPPORTS.f1 + cr.perClass.CONTRADICTS.f1) / 2).toFixed(3), contradictionRecall: +cr.perClass.CONTRADICTS.recall.toFixed(3), contradictionPrecision: +cr.perClass.CONTRADICTS.precision.toFixed(3), falseSupportOnContradicts: +(g.filter((p) => p.gold === "CONTRADICTS" && p.pred === "SUPPORTS").length / Math.max(1, nx)).toFixed(3) };
}
