/**
 * Final candidate vs baseline across workspace sizes (Parts Q/R/V). Cached Gemini vectors only.
 *   baseline  = Milestone 3 production order (global dense)
 *   candidate = intent-routed: single-paper → document prior (soft-score β=2, doc rep);
 *               multi-paper → dense + at most 2 chunks per paper in the top 10.
 */
import { writeFileSync } from "node:fs";
import { answerable, units, titles, score, agg, split, dot, targetPaper, type Q } from "./m4-core.mjs";
import { embedders } from "./embedders.mjs";
import { docRep } from "./m4-docs.mjs";
import { embeddingText } from "../../src/lib/rag/chunker";
import { analyzeQuery } from "../../src/lib/rag/query-features";
import { rankWithDocumentPrior, capPerDocument } from "../../src/lib/rag/doc-ranking";
import type { LabChunk } from "./chunking.mjs";

const ORDER = ["bert", "roberta", "albert", "distilbert", "electra", "transformer", "xlnet", "t5", "reformer", "longformer", "linformer", "performer", "transformer_xl"];
const e = embedders().find((x) => x.id === "gemini-embedding-2@768")!;
const bertSet = answerable.filter((q) => q.groups!.every((g) => g.paper === "bert"));
const out: Record<string, unknown>[] = [];
for (const n of [1, 5, 10, 13]) {
  const papers = ORDER.slice(0, n);
  const all = units("section_v1", papers);
  const cv = await e.embed(all.map((u) => embeddingText(titles.get(u.paper) ?? null, u)), "document");
  const rv = await e.embed(papers.map((p) => docRep(p, "title_abstract")), "document");
  const eligible = answerable.filter((q) => q.groups!.every((g) => papers.includes(g.paper)));
  const qv = new Map((await e.embed(answerable.map((q) => q.question), "query")).map((v, i) => [answerable[i].id, v]));
  const t0 = performance.now();
  const rank = (q: Q, mode: "baseline" | "candidate"): LabChunk[] => {
    const v = qv.get(q.id)!;
    const cands = all.map((u, i) => ({ item: u, doc: u.paper, score: dot(v, cv[i]) })).sort((a, b) => b.score - a.score);
    if (mode === "baseline") return cands.map((c) => c.item);
    if (analyzeQuery(q.question).multiPaper) return capPerDocument(cands, 2, 10).map((c) => c.item);
    const docScores = new Map(papers.map((p, i) => [p, dot(v, rv[i])]));
    return rankWithDocumentPrior(cands.slice(0, 50), docScores, 2).map((c) => c.item).concat(cands.slice(50).map((c) => c.item));
  };
  const ms = (performance.now() - t0);
  for (const [label, set] of [["all eligible", eligible], ["fixed BERT-only set", bertSet]] as const) {
    for (const mode of ["baseline", "candidate"] as const) {
      const rows = set.map((q) => ({ q, r: score(all, q, rank(q, mode)) }));
      const routed = set.filter((q) => targetPaper(q)).map((q) => { const v = qv.get(q.id)!; const best = papers.map((p, i) => [p, dot(v, rv[i])] as const).sort((a, b) => b[1] - a[1])[0][0]; return +(best === targetPaper(q)); });
      const row = { papers: n, chunks: all.length, set: label, mode, ...agg(rows.map((x) => x.r)), testMRR: agg(rows.filter((x) => split(x.q) === "test").map((x) => x.r)).MRR, docRoutingAcc: routed.length ? +(routed.reduce((a, b) => a + b, 0) / routed.length).toFixed(3) : null, providerCallsPerQuery: 0 };
      out.push(row);
      console.log(`${String(n).padStart(2)}p ${label.padEnd(20)} ${mode.padEnd(9)} n=${row.n} MRR=${row.MRR} R@1=${row["R@1"]} R@5=${row["R@5"]} R@10=${row["R@10"]} nDCG10=${row["nDCG@10"]} wrong5=${row.wrongDoc5} docRoute=${row.docRoutingAcc} testMRR=${row.testMRR}`);
    }
  }
  void ms;
}
console.log("EMBEDDING STATS", JSON.stringify(e.stats));
writeFileSync("eval/results/m4/final-scaling.json", JSON.stringify(out, null, 2));
