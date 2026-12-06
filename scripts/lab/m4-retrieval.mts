/**
 * Parts E, I, J, K, L, M — ranking experiments on cached Gemini vectors (0 new API calls).
 * Parameters are selected on the DEV split only; TEST and ALL are reported for every strategy.
 *   npx tsx --env-file=.env.local scripts/lab/m4-retrieval.mts [--papers=N]
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { titles, answerable, units, score, agg, split, dot, targetPaper, isRelevant, type Q, type Row } from "./m4-core.mjs";
import { embedders } from "./embedders.mjs";
import { docRep } from "./m4-docs.mjs";
import { connect } from "../lib/pg.mjs";
import { embeddingText } from "../../src/lib/rag/chunker";
import { analyzeQuery } from "../../src/lib/rag/query-features";
import type { LabChunk } from "./chunking.mjs";

const nPapers = Number(process.argv.find((a) => a.startsWith("--papers="))?.split("=")[1] ?? 13);
const ORDER = ["bert", "roberta", "albert", "distilbert", "electra", "transformer", "xlnet", "t5", "reformer", "longformer", "linformer", "performer", "transformer_xl"];
const papers = ORDER.slice(0, nPapers);
const e = embedders().find((x) => x.id === "gemini-embedding-2@768")!;
const all = units("section_v1", papers);
const chunkVec = await e.embed(all.map((u) => embeddingText(titles.get(u.paper) ?? null, u)), "document");
const repVec = await e.embed(papers.map((p) => docRep(p, "title_abstract")), "document");
const qs = answerable.filter((q) => q.groups!.every((g) => papers.includes(g.paper)));
const qVec = await e.embed(qs.map((q) => q.question), "query");
if (e.stats.misses > 0) throw new Error(`unexpected ${e.stats.misses} new embeddings — this experiment must be fully cached`);

// Lexical arm: production query construction/ranking over the lab copy of the same chunks.
const db = await connect();
const lexCache = new Map<string, string[]>();
async function lexical(q: string) {
  if (!lexCache.has(q)) {
    const r = await db.query<{ chunk_key: string }>("select chunk_key from eval_lab.lexical('section_v1', $1, $2, 30)", [q, papers]);
    lexCache.set(q, r.rows.map((x) => x.chunk_key));
  }
  return lexCache.get(q)!;
}
const byKey = new Map(all.map((u, i) => [u.key, i]));

// ---------------------------------------------------------------------------- strategies
type Ctx = { qi: number; q: Q; sims: number[]; docScore: Map<string, number>; docRank: string[] };
const minmax = (xs: number[]) => { const lo = Math.min(...xs), hi = Math.max(...xs); return (x: number) => (hi > lo ? (x - lo) / (hi - lo) : 0); };
const order = (scores: number[]) => scores.map((s, i) => [i, s] as const).sort((a, b) => b[1] - a[1]).map((x) => x[0]);

const S = {
  dense: (c: Ctx) => order(c.sims),
  hardTopK: (k: number) => (c: Ctx) => { const keep = new Set(c.docRank.slice(0, k)); return order(c.sims).filter((i) => keep.has(all[i].paper)); },
  /** top-k documents first, then the global remainder (no recall loss beyond top-k). */
  fallbackTopK: (k: number) => (c: Ctx) => { const keep = new Set(c.docRank.slice(0, k)); const o = order(c.sims); return [...o.filter((i) => keep.has(all[i].paper)), ...o.filter((i) => !keep.has(all[i].paper))]; },
  /** soft prior on normalised scores over the top-50 chunk candidates. */
  softScore: (beta: number) => (c: Ctx) => {
    const cand = order(c.sims).slice(0, 50);
    const nc = minmax(cand.map((i) => c.sims[i]));
    const nd = minmax([...c.docScore.values()]);
    return cand.map((i) => [i, nc(c.sims[i]) + beta * nd(c.docScore.get(all[i].paper)!)] as const).sort((a, b) => b[1] - a[1]).map((x) => x[0]);
  },
  /** scale-free: reciprocal-rank combination of chunk rank and its document's rank. */
  softRank: (w: number) => (c: Ctx) => {
    const cand = order(c.sims).slice(0, 50);
    return cand.map((i, r) => [i, 1 / (60 + r + 1) + w / (60 + c.docRank.indexOf(all[i].paper) + 1)] as const).sort((a, b) => b[1] - a[1]).map((x) => x[0]);
  },
};

function ctx(qi: number, q: Q, docSource: "rep" | "chunkmax"): Ctx {
  const sims = all.map((_, i) => dot(qVec[qi], chunkVec[i]));
  const docScore = new Map<string, number>();
  if (docSource === "rep") papers.forEach((p, i) => docScore.set(p, dot(qVec[qi], repVec[i])));
  else all.forEach((u, i) => docScore.set(u.paper, Math.max(docScore.get(u.paper) ?? -1, sims[i])));
  const docRank = [...docScore].sort((a, b) => b[1] - a[1]).map((x) => x[0]);
  return { qi, q, sims, docScore, docRank };
}

type Strat = { id: string; docSource: "rep" | "chunkmax"; run: (c: Ctx) => number[] };
const strategies: Strat[] = [
  { id: "dense", docSource: "rep", run: S.dense },
  ...[1, 3, 5].map((k) => ({ id: `hard-top${k}`, docSource: "rep" as const, run: S.hardTopK(k) })),
  ...[1, 3].map((k) => ({ id: `fallback-top${k}`, docSource: "rep" as const, run: S.fallbackTopK(k) })),
  ...[0.1, 0.25, 0.5, 1, 2].flatMap((b) => (["rep", "chunkmax"] as const).map((src) => ({ id: `soft-score(β=${b},${src})`, docSource: src, run: S.softScore(b) }))),
  ...[0.5, 1, 2].flatMap((w) => (["rep", "chunkmax"] as const).map((src) => ({ id: `soft-rank(w=${w},${src})`, docSource: src, run: S.softRank(w) }))),
];

const perStrategy = new Map<string, { q: Q; row: Row; ranking: LabChunk[] }[]>();
const t0 = performance.now();
for (const s of strategies) {
  const rows = qs.map((q, qi) => {
    const c = ctx(qi, q, s.docSource);
    const ranking = s.run(c).map((i) => all[i]);
    return { q, row: score(all, q, ranking), ranking };
  });
  perStrategy.set(s.id, rows);
}
const rankMs = (performance.now() - t0) / (strategies.length * qs.length);

const pick = (rows: { q: Q; row: Row }[], f: (q: Q) => boolean) => agg(rows.filter((r) => f(r.q)).map((r) => r.row));
const table = strategies.map((s) => {
  const rows = perStrategy.get(s.id)!;
  return { strategy: s.id, all: pick(rows, () => true), dev: pick(rows, (q) => split(q) === "dev"), test: pick(rows, (q) => split(q) === "test") };
});
// Model selection on DEV only (MRR, ties → R@5), within each family.
const family = (id: string) => id.split("(")[0].replace(/[0-9]+$/, "");
const selected = new Map<string, string>();
for (const t of table) {
  const f = family(t.strategy);
  const cur = table.find((x) => x.strategy === selected.get(f));
  if (!cur || (t.dev.MRR as number) > (cur.dev.MRR as number) || ((t.dev.MRR as number) === (cur.dev.MRR as number) && (t.dev["R@5"] as number) > (cur.dev["R@5"] as number))) selected.set(f, t.strategy);
}

// Per-category breakdown for dense vs dev-selected strategies.
const categories = [...new Set(qs.map((q) => q.type))];
const byCategory = Object.fromEntries([...new Set(["dense", ...selected.values()])].map((sid) => [sid, Object.fromEntries(categories.map((c) => [c, pick(perStrategy.get(sid)!, (q) => q.type === c)]))]));
const kinds = [...new Set(qs.map((q) => analyzeQuery(q.question).kind))];
const byKind = Object.fromEntries([...new Set(["dense", ...selected.values()])].map((sid) => [sid, Object.fromEntries(kinds.map((k) => [k, pick(perStrategy.get(sid)!, (q) => analyzeQuery(q.question).kind === k)]))]));

// ---------------------------------------------------------------------------- J: lexical augmentation
const lexStats = { questions: qs.length, addedCandidates: 0, addedRelevant: 0, groupsRecoveredOnlyByLexical: 0, groupsMissedByDense30: 0, questionsWithAddedRelevant: [] as string[] };
for (const [qi, q] of qs.entries()) {
  const dense30 = order(all.map((_, i) => dot(qVec[qi], chunkVec[i]))).slice(0, 30).map((i) => all[i]);
  const lexOnly = (await lexical(q.question)).filter((k) => !dense30.some((u) => u.key === k)).slice(0, 10).map((k) => all[byKey.get(k)!]).filter(Boolean);
  lexStats.addedCandidates += lexOnly.length;
  const rel = lexOnly.filter((u) => q.groups!.some((g) => isRelevant(u, g)));
  lexStats.addedRelevant += rel.length;
  if (rel.length) lexStats.questionsWithAddedRelevant.push(q.id);
  for (const g of q.groups!) {
    if (!dense30.some((u) => isRelevant(u, g))) {
      lexStats.groupsMissedByDense30++;
      if (lexOnly.some((u) => isRelevant(u, g))) lexStats.groupsRecoveredOnlyByLexical++;
    }
  }
}

// ---------------------------------------------------------------------------- K: duplicates
const dedup = { pairsCos95: 0, crossPaperCos95: 0, exactNormalised: 0, shingle80: 0, examples: [] as string[] };
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
const shingles = (t: string) => { const w = norm(t).split(" "); const s = new Set<string>(); for (let i = 0; i + 5 <= w.length; i++) s.add(w.slice(i, i + 5).join(" ")); return s; };
const sh = all.map((u) => shingles(u.content));
for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
  const c = dot(chunkVec[i], chunkVec[j]);
  if (norm(all[i].content) === norm(all[j].content)) dedup.exactNormalised++;
  let inter = 0; for (const x of sh[i]) if (sh[j].has(x)) inter++;
  const cont = inter / Math.max(1, Math.min(sh[i].size, sh[j].size));
  if (cont >= 0.8) dedup.shingle80++;
  if (c >= 0.95) {
    dedup.pairsCos95++;
    if (all[i].paper !== all[j].paper) { dedup.crossPaperCos95++; if (dedup.examples.length < 6) dedup.examples.push(`${all[i].key} ~ ${all[j].key} cos=${c.toFixed(3)} shingle=${cont.toFixed(2)}`); }
  }
}

// ---------------------------------------------------------------------------- L: diversification
const multi = qs.filter((q) => new Set(q.groups!.map((g) => g.paper)).size > 1);
const single = qs.filter((q) => new Set(q.groups!.map((g) => g.paper)).size === 1);
const divers = {
  none: (r: LabChunk[]) => r,
  docCap2: (r: LabChunk[]) => { const n = new Map<string, number>(); const head: LabChunk[] = [], tail: LabChunk[] = []; for (const u of r) { const c = n.get(u.paper) ?? 0; (c < 2 && head.length < 10 ? head : tail).push(u); if (c < 2) n.set(u.paper, c + 1); } return [...head, ...tail]; },
  roundRobin: (r: LabChunk[]) => { const by = new Map<string, LabChunk[]>(); for (const u of r.slice(0, 30)) (by.get(u.paper) ?? by.set(u.paper, []).get(u.paper)!).push(u); const qsx = [...by.values()]; const out: LabChunk[] = []; while (qsx.some((x) => x.length)) for (const x of qsx) if (x.length) out.push(x.shift()!); return [...out, ...r.slice(30)]; },
  mmr: (r: LabChunk[], qi: number) => { const cand = r.slice(0, 30); const sel: LabChunk[] = []; const sim = (a: LabChunk, b: LabChunk) => dot(chunkVec[byKey.get(a.key)!], chunkVec[byKey.get(b.key)!]); while (cand.length && sel.length < 10) { let best = 0, bs = -Infinity; cand.forEach((u, i) => { const rel = dot(qVec[qi], chunkVec[byKey.get(u.key)!]); const red = sel.length ? Math.max(...sel.map((s) => sim(u, s))) : 0; const v = 0.7 * rel - 0.3 * red; if (v > bs) { bs = v; best = i; } }); sel.push(cand.splice(best, 1)[0]); } return [...sel, ...cand, ...r.slice(30)]; },
};
const base = [...selected.values()].find((x) => x.startsWith("soft")) ?? "dense";
const divTable = Object.fromEntries((["dense", base] as const).flatMap((sid) => Object.entries(divers).map(([name, f]) => {
  const run = (set: Q[]) => agg(set.map((q) => { const qi = qs.indexOf(q); const rk = f(perStrategy.get(sid)![qi].ranking, qi); return score(all, q, rk); }));
  return [`${sid} + ${name}`, { multiPaper: run(multi), singlePaper: run(single) }];
})));

// ---------------------------------------------------------------------------- M: wrong-document analysis
function analysis(sid: string) {
  return perStrategy.get(sid)!.filter((r) => targetPaper(r.q) && r.row.firstRelevant && r.row.firstRelevant > 1).map((r) => {
    const target = targetPaper(r.q)!;
    const above = r.ranking.slice(0, r.row.firstRelevant! - 1);
    const wrong = above.filter((u) => u.paper !== target);
    const top = above[0];
    return {
      id: r.q.id, type: r.q.type, question: r.q.question, target, firstRelevant: r.row.firstRelevant,
      outrankedBy: above.map((u) => `${u.paper}#${u.index} [${u.section ?? "-"}] ${u.content.slice(0, 110).replace(/\s+/g, " ")}`),
      wrongDocAbove: wrong.length, sameDocAbove: above.length - wrong.length,
      topMentionsTargetTitleWord: top ? titles.get(target)!.split(/[:\s]/)[0].length > 2 && top.content.toLowerCase().includes(titles.get(target)!.split(/[:\s]/)[0].toLowerCase()) : false,
    };
  });
}
const wrongDoc = { dense: analysis("dense"), [base]: analysis(base) };

await db.end();
mkdirSync("eval/results/m4", { recursive: true });
const out = { papers: nPapers, questions: qs.length, split: { dev: qs.filter((q) => split(q) === "dev").length, test: qs.filter((q) => split(q) === "test").length }, embeddingStats: e.stats, rankCpuMsPerQuery: +rankMs.toFixed(2), selectedOnDev: Object.fromEntries(selected), table, byCategory, byKind, lexical: lexStats, dedup, diversification: divTable, wrongDoc };
writeFileSync(`eval/results/m4/retrieval-${nPapers}p.json`, JSON.stringify(out, null, 2));
console.log(JSON.stringify({ papers: nPapers, n: qs.length, split: out.split, stats: e.stats, selectedOnDev: out.selectedOnDev }));
for (const t of table) console.log(`${t.strategy.padEnd(30)} ALL MRR=${t.all.MRR} R@1=${t.all["R@1"]} R@5=${t.all["R@5"]} R@10=${t.all["R@10"]} nDCG10=${t.all["nDCG@10"]} wrong5=${t.all.wrongDoc5} | dev MRR=${t.dev.MRR} | test MRR=${t.test.MRR} R@5=${t.test["R@5"]}`);
