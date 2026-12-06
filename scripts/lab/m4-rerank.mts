/** Part N — rerankers on top of the Milestone 4 candidate ranking (13 papers, cached Gemini, local cross-encoders). */
import { writeFileSync } from "node:fs";
import { answerable, manifest, units, titles, score, agg, split, dot, type Q } from "./m4-core.mjs";
import { embedders } from "./embedders.mjs";
import { docRep } from "./m4-docs.mjs";
import { RERANKERS } from "./rerankers.mjs";
import { embeddingText } from "../../src/lib/rag/chunker";
import { analyzeQuery } from "../../src/lib/rag/query-features";
import { capPerDocument, rankWithDocumentPrior } from "../../src/lib/rag/doc-ranking";
import { percentile } from "../../src/lib/rag/eval-metrics";
import type { LabChunk } from "./chunking.mjs";

const e = embedders().find((x) => x.id === "gemini-embedding-2@768")!;
const papers = manifest.papers.map((p) => p.key);
const all = units("section_v1");
const cv = await e.embed(all.map((u) => embeddingText(titles.get(u.paper) ?? null, u)), "document");
const rv = await e.embed(papers.map((p) => docRep(p, "title_abstract")), "document");
const qv = await e.embed(answerable.map((q) => q.question), "query");
const candidate = (q: Q, qi: number): LabChunk[] => {
  const c = all.map((u, i) => ({ item: u, doc: u.paper, score: dot(qv[qi], cv[i]) })).sort((a, b) => b.score - a.score);
  if (analyzeQuery(q.question).multiPaper) return capPerDocument(c, 2, 10).map((x) => x.item);
  return [...rankWithDocumentPrior(c.slice(0, 50), new Map(papers.map((p, i) => [p, dot(qv[qi], rv[i])])), 2).map((x) => x.item), ...c.slice(50).map((x) => x.item)];
};
const results = [];
const which = (process.env.RERANKERS ?? "none,ms-marco-MiniLM-L-6-v2,bge-reranker-v2-m3").split(",");
for (const id of which) {
  const r = RERANKERS.find((x) => x.id === id);
  const lat: number[] = [];
  const rows = [];
  for (const [qi, q] of answerable.entries()) {
    let ranking = candidate(q, qi);
    if (r) {
      const pool = ranking.slice(0, 30);
      const t0 = performance.now();
      const s = await r.score(q.question, pool.map((u) => `${titles.get(u.paper)} — ${u.section ?? ""}\n${u.content}`));
      lat.push(performance.now() - t0);
      ranking = [...pool.map((u, i) => [u, s[i]] as const).sort((a, b) => b[1] - a[1]).map((x) => x[0]), ...ranking.slice(30)];
    }
    rows.push({ q, r: score(all, q, ranking) });
  }
  const row = { reranker: id, all: agg(rows.map((x) => x.r)), test: agg(rows.filter((x) => split(x.q) === "test").map((x) => x.r)), p50ms: lat.length ? Math.round(percentile(lat, 50)) : 0, p95ms: lat.length ? Math.round(percentile(lat, 95)) : 0 };
  results.push(row);
  console.log(`${id.padEnd(24)} MRR=${row.all.MRR} R@1=${row.all["R@1"]} R@5=${row.all["R@5"]} R@10=${row.all["R@10"]} nDCG10=${row.all["nDCG@10"]} wrong5=${row.all.wrongDoc5} testMRR=${row.test.MRR} p50=${row.p50ms}ms p95=${row.p95ms}ms`);
}
writeFileSync("eval/results/m4/rerank-on-candidate.json", JSON.stringify(results, null, 2));
