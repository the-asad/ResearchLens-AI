/** Part H — deterministic intent analysis vs dataset labels (no API). */
import { writeFileSync } from "node:fs";
import { dataset } from "./m4-core.mjs";
import { analyzeQuery } from "../../src/lib/rag/query-features";
const qs = dataset.questions.filter((q) => !q.unanswerable);
const truthMulti = (q: (typeof qs)[number]) => new Set(q.groups!.map((g) => g.paper)).size > 1;
let tp = 0, fp = 0, fn = 0, tn = 0;
const errors: string[] = [];
for (const q of qs) {
  const p = analyzeQuery(q.question).multiPaper, t = truthMulti(q);
  if (p && t) tp++; else if (p && !t) { fp++; errors.push(`FP ${q.id}: ${q.question}`); } else if (!p && t) { fn++; errors.push(`FN ${q.id}: ${q.question}`); } else tn++;
}
const kinds = Object.fromEntries([...new Set(qs.map((q) => q.type))].map((t) => [t, qs.filter((q) => q.type === t).map((q) => analyzeQuery(q.question).kind).reduce<Record<string, number>>((m, k) => ((m[k] = (m[k] ?? 0) + 1), m), {})]));
const probes = ["Compare BERT and RoBERTa pretraining", "What value does Table 3 report?", "What does Figure 2 show?", "What is warmup_steps?", "Which papers report results on GLUE?"].map((x) => ({ q: x, ...analyzeQuery(x) })).map(({ q, kind, multiPaper, table, figure }) => ({ q, kind, multiPaper, table, figure }));
const out = { multiPaper: { tp, fp, fn, tn, precision: +(tp / Math.max(1, tp + fp)).toFixed(3), recall: +(tp / Math.max(1, tp + fn)).toFixed(3) }, errors, kindsByDatasetType: kinds, probes };
writeFileSync("eval/results/m4/intent.json", JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 1));
