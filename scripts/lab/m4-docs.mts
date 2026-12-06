/**
 * Part D — document-level retrieval benchmark.
 *   npx tsx --env-file=.env.local scripts/lab/m4-docs.mts [--allow-api]
 * Without --allow-api, prints the API plan (vectors needed / cached / new calls) and runs only
 * what is fully cached. Document representations are deterministic (no LLM summaries).
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { manifest, titles, blocks, answerable, units, targetPaper, split, dot } from "./m4-core.mjs";
import { embedders, LAB_SCOPE } from "./embedders.mjs";
import { fileEmbeddingStore } from "./embed-store.mjs";
import { cacheKey, contentHash } from "../../src/lib/rag/embedding-cache";
import { embeddingText } from "../../src/lib/rag/chunker";
import { mean } from "../../src/lib/rag/eval-metrics";
import { documentRepresentation } from "../../src/lib/rag/doc-representation";

const allowApi = process.argv.includes("--allow-api");
const isMain = import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("m4-docs.mts");
const modelArg = process.argv.find((a) => a.startsWith("--model="))?.split("=")[1] ?? "gemini-embedding-2@768";

export function abstractOf(paper: string) {
  const b = blocks.get(paper)!;
  const i = b.findIndex((x) => x.kind === "heading" && /^abstract$/i.test(x.text.replace(/[.:]$/, "")));
  const paras: string[] = [];
  if (i >= 0) for (let j = i + 1; j < b.length && b[j].kind !== "heading" && paras.join(" ").length < 2000; j++) paras.push(b[j].text);
  return paras.join(" ").slice(0, 2000);
}
export function headingsOf(paper: string) {
  return blocks.get(paper)!.filter((x) => x.kind === "heading").map((x) => x.text).join("; ").slice(0, 1200);
}
export function docRep(paper: string, variant: "title" | "title_abstract" | "title_abstract_headings") {
  const t = `Paper: ${titles.get(paper)}`;
  if (variant === "title") return t;
  // Production builder (src/lib/rag/doc-representation.ts) — identical text, so cached vectors match.
  if (variant === "title_abstract") return documentRepresentation(titles.get(paper) ?? null, blocks.get(paper)!);
  return `${t}\n\nAbstract: ${abstractOf(paper)}\n\nSections: ${headingsOf(paper)}`;
}

if (isMain) {
const e = embedders().find((x) => x.id === modelArg)!;
const papers = manifest.papers.map((p) => p.key);
const variants = ["title", "title_abstract", "title_abstract_headings"] as const;
const repTexts = variants.flatMap((v) => papers.map((p) => docRep(p, v)));
const chunkUnits = units("section_v1");
const chunkTexts = chunkUnits.map((u) => embeddingText(titles.get(u.paper) ?? null, u));
const qs = answerable.filter((q) => targetPaper(q));

// ---- API plan (no calls yet) --------------------------------------------------------------
const store = fileEmbeddingStore(e.id);
const spec = (taskType: "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY") => ({ provider: e.runtime === "api" ? "gemini" : "local-onnx", model: e.id === "gemini-embedding-2@768" ? "gemini-embedding-2" : e.id, dimensions: e.dims, taskType, modality: "text" as const, configVersion: e.configVersion });
async function coverage(texts: string[], task: "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY") {
  const uniq = [...new Set(texts)];
  const found = await store.getMany(LAB_SCOPE, uniq.map((t) => cacheKey(spec(task), LAB_SCOPE, contentHash(t))));
  return { needed: uniq.length, cached: found.size, newCalls: uniq.length - found.size };
}
const plan = {
  model: e.id,
  docRepresentations: await coverage(repTexts, "RETRIEVAL_DOCUMENT"),
  chunks: await coverage(chunkTexts, "RETRIEVAL_DOCUMENT"),
  queries: await coverage(qs.map((q) => q.question), "RETRIEVAL_QUERY"),
};
console.log("API PLAN", JSON.stringify(plan));
const newCalls = plan.docRepresentations.newCalls + plan.chunks.newCalls + plan.queries.newCalls;
if (newCalls > 0 && e.runtime === "api" && !allowApi) {
  console.log(`Dry run: ${newCalls} new ${e.id} embeddings required. Re-run with --allow-api to embed them.`);
  process.exit(0);
}

// ---- embed (cache-first) -------------------------------------------------------------------
const repVec = await e.embed(repTexts, "document");
const chunkVec = await e.embed(chunkTexts, "document");
const qVec = await e.embed(qs.map((q) => q.question), "query");
console.log("EMBEDDING STATS", JSON.stringify(e.stats));

// ---- document ranking ---------------------------------------------------------------------
type Method = { id: string; scores(qi: number): Map<string, number> };
const repScores = (v: (typeof variants)[number]) => (qi: number) => new Map(papers.map((p, i) => [p, dot(qVec[qi], repVec[variants.indexOf(v) * papers.length + i])]));
const chunkSims = (qi: number) => chunkUnits.map((u, i) => [u.paper, dot(qVec[qi], chunkVec[i])] as const);
const chunkAgg = (k: number) => (qi: number) => {
  const by = new Map<string, number[]>();
  for (const [p, s] of chunkSims(qi)) (by.get(p) ?? by.set(p, []).get(p)!).push(s);
  return new Map([...by].map(([p, s]) => [p, mean(s.sort((a, b) => b - a).slice(0, k))]));
};
/** Rank fusion of a representation ranking and chunk-max ranking (RRF, k=60) — scale-free. */
const fusedDoc = (a: Method, b: Method) => (qi: number) => {
  const ra = [...a.scores(qi)].sort((x, y) => y[1] - x[1]).map((x) => x[0]);
  const rb = [...b.scores(qi)].sort((x, y) => y[1] - x[1]).map((x) => x[0]);
  return new Map(papers.map((p) => [p, 1 / (60 + ra.indexOf(p) + 1) + 1 / (60 + rb.indexOf(p) + 1)]));
};
const methods: Method[] = [
  ...variants.map((v) => ({ id: `rep:${v}`, scores: repScores(v) })),
  { id: "chunks:max", scores: chunkAgg(1) },
  { id: "chunks:top3mean", scores: chunkAgg(3) },
];
methods.push({ id: "rrf(rep:title_abstract, chunks:max)", scores: fusedDoc(methods[1], methods[3]) });

const results = [];
for (const m of methods) {
  const per = qs.map((q, qi) => {
    const ranked = [...m.scores(qi)].sort((a, b) => b[1] - a[1]).map((x) => x[0]);
    const r = ranked.indexOf(targetPaper(q)!) + 1;
    return { id: q.id, type: q.type, split: split(q), rank: r, top: ranked[0] };
  });
  const f = (rows: typeof per) => ({ n: rows.length, "docR@1": +mean(rows.map((x) => +(x.rank === 1))).toFixed(3), "docR@3": +mean(rows.map((x) => +(x.rank <= 3))).toFixed(3), docMRR: +mean(rows.map((x) => 1 / x.rank)).toFixed(3) });
  const row = { method: m.id, all: f(per), dev: f(per.filter((x) => x.split === "dev")), test: f(per.filter((x) => x.split === "test")), misses: per.filter((x) => x.rank !== 1).map((x) => `${x.id}→${x.top}(${x.rank})`) };
  results.push(row);
  console.log(JSON.stringify(row));
}
mkdirSync("eval/results/m4", { recursive: true });
writeFileSync(`eval/results/m4/doc-ranking-${e.id.replace(/[^a-z0-9.-]/gi, "_")}.json`, JSON.stringify({ plan, stats: e.stats, results, abstracts: Object.fromEntries(papers.map((p) => [p, abstractOf(p).length])) }, null, 2));

}
