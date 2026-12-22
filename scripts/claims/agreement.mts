/**
 * Score a completed blind sheet against the gold labels (no API): Cohen's κ on verdicts (overall and per
 * split), the confusion of disagreements, and a list of claims needing adjudication. Does NOT change any
 * label — adjudicated changes are recorded by hand in eval/datasets/claimcheck-v1.adjudications.json.
 *   npx tsx scripts/claims/agreement.mts eval/datasets/claimcheck-v1.annotation/<annotator>.csv
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { Dataset, VERDICTS, type Verdict } from "../../src/lib/claims/schema";
import { cohensKappa } from "../../src/lib/claims/metrics";

const file = process.argv[2];
if (!file) throw new Error("usage: agreement.mts <completed-sheet.csv>");
const parseCsv = (text: string) => text.trim().split(/\r?\n/).slice(1).map((line) => [...line.matchAll(/"((?:[^"]|"")*)"|([^,]+)|(?<=,)(?=,|$)/g)].map((m) => (m[1] ?? m[2] ?? "").replace(/""/g, '"')));
const ds = Dataset.parse(JSON.parse(readFileSync("eval/datasets/claimcheck-v1.json", "utf8")));
const split = JSON.parse(readFileSync("eval/datasets/claimcheck-v1.split.json", "utf8")) as { claims: Record<string, { split: string }> };
const gold = new Map(ds.claims.map((c) => [c.id, c]));
const rows = parseCsv(readFileSync(file, "utf8")).filter((r) => r[3]?.trim());
const bad = rows.filter((r) => !(VERDICTS as readonly string[]).includes(r[3].trim()));
if (bad.length) throw new Error(`unknown verdict labels: ${bad.map((r) => `${r[0]}=${r[3]}`).join(", ")}`);
const pairs = rows.map((r) => ({ id: r[0], a: r[3].trim() as Verdict, g: gold.get(r[0])!.verdict, split: split.claims[r[0]].split }));
const k = (ps: typeof pairs) => (ps.length ? cohensKappa(ps.map((p) => p.g), ps.map((p) => p.a)) : null);
const report = {
  annotated: pairs.length,
  overall: k(pairs),
  bySplit: Object.fromEntries(["train", "dev", "test"].map((s) => [s, k(pairs.filter((p) => p.split === s))])),
  disagreements: pairs.filter((p) => p.a !== p.g).map((p) => ({ id: p.id, gold: p.g, annotator: p.a, split: p.split })),
  target: "kappa >= 0.70 before M5 thresholds are trusted (protocol §6)",
};
mkdirSync("eval/results/m5", { recursive: true });
writeFileSync("eval/results/m5/annotation-agreement.json", JSON.stringify(report, null, 1) + "\n");
console.log(JSON.stringify({ annotated: report.annotated, overall: report.overall, disagreements: report.disagreements.length }, null, 1));
