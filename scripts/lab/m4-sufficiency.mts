/**
 * Part P — can retrieval signals replace the LLM sufficiency grader?
 * Features per question (Gemini, 13 papers, candidate ranking): top-1 chunk cosine, top1−top2
 * margin, best document-representation cosine, agreement(top chunk's paper = top document).
 * Reports AUROC (answerable vs unanswerable) and the threshold trade-off. Needs the 5 unanswerable
 * questions' query vectors (5 new calls; dry-run plan without --allow-api).
 */
import { writeFileSync } from "node:fs";
import { dataset, manifest, units, titles, dot } from "./m4-core.mjs";
import { embedders, LAB_SCOPE } from "./embedders.mjs";
import { fileEmbeddingStore } from "./embed-store.mjs";
import { docRep } from "./m4-docs.mjs";
import { cacheKey, contentHash } from "../../src/lib/rag/embedding-cache";
import { embeddingText } from "../../src/lib/rag/chunker";

const e = embedders().find((x) => x.id === "gemini-embedding-2@768")!;
const qs = dataset.questions;
const store = fileEmbeddingStore(e.id);
const spec = { provider: "gemini", model: "gemini-embedding-2", dimensions: 768, taskType: "RETRIEVAL_QUERY" as const, modality: "text" as const, configVersion: e.configVersion };
const have = await store.getMany(LAB_SCOPE, qs.map((q) => cacheKey(spec, LAB_SCOPE, contentHash(q.question))));
const newCalls = qs.length - have.size;
console.log("API PLAN", JSON.stringify({ queries: qs.length, cached: have.size, newCalls }));
if (newCalls && !process.argv.includes("--allow-api")) { console.log("Dry run."); process.exit(0); }

const papers = manifest.papers.map((p) => p.key);
const all = units("section_v1");
const cv = await e.embed(all.map((u) => embeddingText(titles.get(u.paper) ?? null, u)), "document");
const rv = await e.embed(papers.map((p) => docRep(p, "title_abstract")), "document");
const qv = await e.embed(qs.map((q) => q.question), "query");
const rows = qs.map((q, i) => {
  const sims = cv.map((v) => dot(qv[i], v)).map((s, k) => [k, s] as const).sort((a, b) => b[1] - a[1]);
  const docs = rv.map((v, k) => [papers[k], dot(qv[i], v)] as const).sort((a, b) => b[1] - a[1]);
  return { id: q.id, answerable: !q.unanswerable, top1: sims[0][1], margin: sims[0][1] - sims[1][1], doc1: docs[0][1], agree: +(all[sims[0][0]].paper === docs[0][0]) };
});
function auroc(f: keyof (typeof rows)[number]) {
  const pos = rows.filter((r) => r.answerable).map((r) => r[f] as number), neg = rows.filter((r) => !r.answerable).map((r) => r[f] as number);
  let wins = 0; for (const p of pos) for (const n of neg) wins += p > n ? 1 : p === n ? 0.5 : 0;
  return +(wins / (pos.length * neg.length)).toFixed(3);
}
const pos = rows.filter((r) => r.answerable), neg = rows.filter((r) => !r.answerable);
const maxNeg = Math.max(...neg.map((r) => r.top1));
const out = {
  n: { answerable: pos.length, unanswerable: neg.length },
  auroc: { top1: auroc("top1"), margin: auroc("margin"), doc1: auroc("doc1"), agree: auroc("agree") },
  top1: { minAnswerable: +Math.min(...pos.map((r) => r.top1)).toFixed(3), maxUnanswerable: +maxNeg.toFixed(3) },
  // Threshold that abstains on EVERY unanswerable question → how many answerable questions would be wrongly abstained?
  falseAbstentionsAtZeroFalseAnswers: pos.filter((r) => r.top1 <= maxNeg).length,
  rows: rows.map((r) => ({ ...r, top1: +r.top1.toFixed(3), margin: +r.margin.toFixed(3), doc1: +r.doc1.toFixed(3) })),
};
writeFileSync("eval/results/m4/sufficiency.json", JSON.stringify(out, null, 2));
console.log(JSON.stringify({ ...out, rows: undefined }));
console.log("EMBEDDING STATS", JSON.stringify(e.stats));
