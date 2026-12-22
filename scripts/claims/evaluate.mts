/**
 * Score a Claimcheck prediction file (JSONL of `Prediction`, src/lib/claims/metrics.ts) — no API.
 *   npx tsx scripts/claims/evaluate.mts --split dev --predictions eval/results/m5/<run>.jsonl
 *   npx tsx scripts/claims/evaluate.mts --split train,dev --baseline always-supported|always-insufficient|always-contradicted|majority-train
 * test requires --final "<purpose>" and CLAIMCHECK_FINAL=1 (logged). Writes JSON + Markdown to eval/results/m5/.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { claimcheckReport, type Prediction } from "../../src/lib/claims/metrics";
import type { Verdict } from "../../src/lib/claims/schema";
import { loadClaimcheck, type Split } from "./load.mjs";
import { evidenceDisjointIds } from "../../src/lib/claims/freeze";

const { values } = parseArgs({ options: { split: { type: "string", default: "dev" }, predictions: { type: "string" }, baseline: { type: "string" }, final: { type: "string" }, out: { type: "string" } } });
const splits = values.split!.split(",") as Split[];
const gold = loadClaimcheck(splits, { final: Boolean(values.final), purpose: values.final });

let preds: Prediction[];
let name: string;
if (values.baseline) {
  name = `baseline-${values.baseline}`;
  const majority = (() => {
    const counts = new Map<Verdict, number>();
    for (const c of loadClaimcheck(["train"])) counts.set(c.verdict, (counts.get(c.verdict) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
  })();
  const fixed: Record<string, Verdict> = { "always-supported": "SUPPORTED", "always-insufficient": "INSUFFICIENT_EVIDENCE", "always-contradicted": "CONTRADICTED", "majority-train": majority };
  if (!fixed[values.baseline]) throw new Error(`unknown baseline ${values.baseline}`);
  preds = gold.map((c) => ({ id: c.id, verdict: fixed[values.baseline!] }));
} else {
  if (!values.predictions) throw new Error("--predictions or --baseline required");
  name = values.predictions.split("/").pop()!.replace(/\.jsonl$/, "");
  preds = readFileSync(values.predictions, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Prediction);
}

// Evidence-disjoint slice: test vs train+dev; dev vs train (never reads test unless test is the target).
const tuning: Split[] = splits.includes("test") ? ["train", "dev"] : splits.includes("dev") ? ["train"] : [];
const others = tuning.length ? loadClaimcheck(tuning).filter((c) => !splits.includes(c.split)) : [];
const disjointIds = others.length ? evidenceDisjointIds(gold, others) : undefined;
const report = claimcheckReport(gold, preds, { evidenceDisjointIds: disjointIds });
const pct = (x: number) => (x * 100).toFixed(1) + "%";
const ci = (x: { estimate: number; lo: number; hi: number }) => `${pct(x.estimate)} [${pct(x.lo)}, ${pct(x.hi)}]`;
const md = [
  `# Claimcheck-v1 — ${name} on ${splits.join("+")}`,
  "",
  `Headline (${report.headline.scope}, n = ${report.headline.n}, 95 % bootstrap CI):`,
  `- **false-support rate: ${ci(report.headline.falseSupportRate)}**`,
  `- macro-F1: ${ci(report.headline.macroF1)} · accuracy: ${ci(report.headline.accuracy)}`,
  ...(report.headlineEvidenceDisjoint
    ? [`- evidence-disjoint slice (n = ${report.headlineEvidenceDisjoint.n}): false support ${ci(report.headlineEvidenceDisjoint.falseSupportRate)}, accuracy ${ci(report.headlineEvidenceDisjoint.accuracy)}`]
    : []),
  "",
  "| slice | n | accuracy | macro-F1 | false support | false support on CONTRADICTED | false contradiction |",
  "|---|---|---|---|---|---|---|",
  ...(["all", "independent", "synthetic"] as const).map((k) => {
    const v = report.verdict[k];
    return `| ${k} | ${v.n} | ${pct(v.accuracy)} | ${pct(v.macroF1)} | ${pct(v.falseSupportRate)} | ${pct(v.falseSupportOnContradicted)} | ${pct(v.falseContradictionRate)} |`;
  }),
  "",
  `Retrieval (n=${report.retrieval.n}): R@5 ${pct(report.retrieval.recallAt[5])}, MRR ${report.retrieval.mrr.toFixed(3)}, paper coverage@10 ${pct(report.retrieval.paperCoverageAt10)} · ` +
    `Stance macro-F1 ${pct(report.stance.macroF1)} (contradiction recall ${pct(report.stance.contradictionRecall)}) · ` +
    `Disagreement preserved ${pct(report.crossPaper.disagreementPreserved)} of ${report.crossPaper.disagreementClaims}`,
].join("\n");
mkdirSync("eval/results/m5", { recursive: true });
const out = values.out ?? `eval/results/m5/${name}-${splits.join("+")}`;
writeFileSync(`${out}.json`, JSON.stringify(report, null, 1) + "\n");
writeFileSync(`${out}.md`, md + "\n");
console.log(md);
