/**
 * Parts F/G — parent-child retrieval. Children (sentence windows) are matched; parents (production
 * section chunks) are returned. Parents that already fit in one child are their own child (same
 * text → same cached vector), which minimises new embeddings.
 *   npx tsx --env-file=.env.local scripts/lab/m4-parentchild.mts --model=bge-base-en-v1.5 [--sizes=80,120,200] [--allow-api]
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { answerable, units, titles, score, agg, split, dot, type Q } from "./m4-core.mjs";
import { embedders, LAB_SCOPE } from "./embedders.mjs";
import { fileEmbeddingStore } from "./embed-store.mjs";
import { docRep } from "./m4-docs.mjs";
import { cacheKey, contentHash } from "../../src/lib/rag/embedding-cache";
import { embeddingText, estimateTokens, splitSentences } from "../../src/lib/rag/chunker";
import type { LabChunk } from "./chunking.mjs";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1] ?? d;
const e = embedders().find((x) => x.id === arg("model", "bge-base-en-v1.5"))!;
const sizes = arg("sizes", "80,120,200").split(",").map(Number);
const allowApi = process.argv.includes("--allow-api");
const ORDER = ["bert", "roberta", "albert", "distilbert", "electra", "transformer", "xlnet", "t5", "reformer", "longformer", "linformer", "performer", "transformer_xl"];
const papersN = Number(arg("papers", "13"));
const parents = units("section_v1", ORDER.slice(0, papersN));
const qs = answerable.filter((q) => q.groups!.every((g) => ORDER.slice(0, papersN).includes(g.paper)));

function children(size: number) {
  const out: { child: LabChunk; parent: LabChunk; text: string }[] = [];
  for (const p of parents) {
    if (estimateTokens(p.content) <= size * 1.5) { out.push({ child: p, parent: p, text: embeddingText(titles.get(p.paper) ?? null, p) }); continue; }
    let buf: string[] = [];
    const flush = () => { if (!buf.length) return; const c = { ...p, key: `${p.key}/c${out.length}`, content: buf.join(" ") }; out.push({ child: c, parent: p, text: embeddingText(titles.get(p.paper) ?? null, c) }); buf = []; };
    for (const s of splitSentences(p.content.replace(/\n\n/g, " "))) { if (buf.length && estimateTokens([...buf, s].join(" ")) > size) flush(); buf.push(s); }
    flush();
  }
  return out;
}

// ---- API plan
const store = fileEmbeddingStore(e.id);
const spec = { provider: e.runtime === "api" ? "gemini" : "local-onnx", model: e.id === "gemini-embedding-2@768" ? "gemini-embedding-2" : e.id, dimensions: e.dims, taskType: "RETRIEVAL_DOCUMENT" as const, modality: "text" as const, configVersion: e.configVersion };
const plans = [];
for (const size of sizes) {
  const texts = [...new Set(children(size).map((c) => c.text))];
  const found = await store.getMany(LAB_SCOPE, texts.map((t) => cacheKey(spec, LAB_SCOPE, contentHash(t))));
  plans.push({ size, vectors: texts.length, cached: found.size, newCalls: texts.length - found.size });
}
console.log("API PLAN", e.id, JSON.stringify(plans));
if (e.runtime === "api" && plans.some((p) => p.newCalls > 0) && !allowApi) { console.log("Dry run (no API calls). Use --allow-api to embed."); process.exit(0); }

// ---- evaluate
const parentVec = await e.embed(parents.map((p) => embeddingText(titles.get(p.paper) ?? null, p)), "document");
const repVec = await e.embed([...new Set(parents.map((p) => p.paper))].map((p) => docRep(p, "title_abstract")), "document");
const qVec = await e.embed(qs.map((q) => q.question), "query");
const results: Record<string, unknown>[] = [];
const report = (label: string, rank: (qi: number, q: Q) => LabChunk[], extra: Record<string, unknown> = {}) => {
  const rows = qs.map((q, qi) => ({ q, r: score(parents, q, rank(qi, q)) }));
  const f = (pred: (q: Q) => boolean) => agg(rows.filter((x) => pred(x.q)).map((x) => x.r));
  const row = { strategy: label, ...extra, all: f(() => true), dev: f((q) => split(q) === "dev"), test: f((q) => split(q) === "test") };
  results.push(row);
  console.log(`${label.padEnd(44)} MRR=${row.all.MRR} R@1=${row.all["R@1"]} R@5=${row.all["R@5"]} R@10=${row.all["R@10"]} nDCG10=${row.all["nDCG@10"]} wrong5=${row.all.wrongDoc5} ctx5=${row.all.ctxTokens5} | dev MRR=${row.dev.MRR} test MRR=${row.test.MRR}`);
};
const byScore = <T,>(items: T[], s: (x: T) => number) => items.map((x) => [x, s(x)] as const).sort((a, b) => b[1] - a[1]).map((x) => x[0]);
report("parents only (section_v1, = M3 dense)", (qi) => byScore(parents.map((_, i) => i), (i) => dot(qVec[qi], parentVec[i])).map((i) => parents[i]));

for (const size of sizes) {
  const ch = children(size);
  const cv = await e.embed(ch.map((c) => c.text), "document");
  const meta = { childTokens: size, vectors: new Set(ch.map((c) => c.text)).size };
  const pIdx = new Map(parents.map((p, i) => [p.key, i]));
  // A: retrieve child → return parent (rank parents by best child)
  const parentByBestChild = (qi: number) => {
    const best = new Map<string, number>();
    ch.forEach((c, i) => { const s = dot(qVec[qi], cv[i]); if (s > (best.get(c.parent.key) ?? -9)) best.set(c.parent.key, s); });
    return byScore([...best.keys()], (k) => best.get(k)!).map((k) => parents[pIdx.get(k)!]);
  };
  report(`child→parent (best child), ${size}t`, parentByBestChild, meta);
  // B: max(best child, parent) — child precision without losing parent-level matches
  report(`max(child, parent), ${size}t`, (qi) => {
    const best = new Map<string, number>();
    ch.forEach((c, i) => { const s = dot(qVec[qi], cv[i]); if (s > (best.get(c.parent.key) ?? -9)) best.set(c.parent.key, s); });
    parents.forEach((p, i) => best.set(p.key, Math.max(best.get(p.key) ?? -9, dot(qVec[qi], parentVec[i]))));
    return byScore([...best.keys()], (k) => best.get(k)!).map((k) => parents[pIdx.get(k)!]);
  }, meta);
  // C: child→parent + document prior (rank-based, w=2, doc rep) when a doc representation exists
  if (repVec) {
    const papers = [...new Set(parents.map((p) => p.paper))];
    report(`child→parent + doc prior (w=2), ${size}t`, (qi) => {
      const docRank = byScore(papers, (p) => dot(qVec[qi], repVec[papers.indexOf(p)]));
      const ranked = parentByBestChild(qi).slice(0, 50);
      return byScore(ranked, (p) => 1 / (60 + ranked.indexOf(p) + 1) + 2 / (60 + docRank.indexOf(p.paper) + 1));
    }, meta);
  }
}
console.log("EMBEDDING STATS", JSON.stringify(e.stats));
mkdirSync("eval/results/m4", { recursive: true });
writeFileSync(`eval/results/m4/parent-child-${e.id.replace(/[^a-z0-9.-]/gi, "_")}-${papersN}p.json`, JSON.stringify({ plans, stats: e.stats, results }, null, 2));
