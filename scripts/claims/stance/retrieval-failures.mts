/**
 * Retrieval failure taxonomy (Milestone 5D). TRAIN + DEV atoms with bearing gold evidence; test never
 * loaded; 0 API calls. Kept separate from gold-evidence stance quality.
 *
 * Retriever: local bge-base-en-v1.5 over section_v1 prose chunks (vectors from the content-addressed
 * embedding cache; production uses Gemini embeddings — a stand-in). A miss = no gold-bearing chunk in the
 * top 5. Profiling showed the previous version spent ~11 s/atom re-scoring 30 long passages with
 * bge-reranker-v2-m3; now ONLY ranking-type misses (gold at rank 6–30) are re-scored, each atom's scores
 * are checkpointed to eval/cache/retrieval-ce/ (git-ignored), progress is logged, and --budget-s stops
 * gracefully (results then marked partial).
 *
 * Primary cause (first rule that applies, deterministic):
 *   parser-extraction   gold evidence text not found in any extracted unit (prose or table)
 *   table-retrieval     evidence only in a table unit (tables are not in this prose index)
 *   chunk-boundary      no single chunk holds the evidence, but its two halves sit in different chunks
 *   candidate-depth     gold chunk below rank 30 (a reranker over the top 30 cannot recover it)
 *   ranking             gold chunk at rank 6–30
 * Attributes (any number): wrong-paper (top-1 from a different paper than the gold), right-paper-wrong-
 * section (all top-5 from the gold paper, none on the gold pages), numeric, lexical-identifier (atom has an
 * identifier token — acronym / CamelCase / alphanumeric / formula — that the gold chunk contains),
 * semantic-paraphrase (atom↔gold-chunk content-word overlap < 0.4), contradicted-claim (gold CONTRADICTS:
 * the query states something the paper does not say).
 *   npx tsx scripts/claims/stance/retrieval-failures.mts [--budget-s 600]
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { env } from "@huggingface/transformers";
import { loadClaimcheck } from "../load.mjs";
import { units, titles } from "../../lab/m4-core.mjs";
import { embedders } from "../../lab/embedders.mjs";
import { RERANKERS } from "../../lab/rerankers.mjs";
import { embeddingText } from "../../../src/lib/rag/chunker";
import { analyzeClaim } from "../../../src/lib/claims/taxonomy";
import { normEvidence } from "../corpus.mjs";
import { allUnits, contentWords } from "./pairs.mjs";

env.allowRemoteModels = false;
const { values } = parseArgs({ options: { "budget-s": { type: "string", default: "600" } } });
const BUDGET_MS = Number(values["budget-s"]) * 1000;
const T0 = performance.now();
const CE_CACHE = "eval/cache/retrieval-ce";
mkdirSync(CE_CACHE, { recursive: true });

const e = embedders().find((x) => x.id === "bge-base-en-v1.5")!;
const ce = RERANKERS.find((r) => r.id === "bge-reranker-v2-m3")!;
const all = units("section_v1");
const chunkVec = await e.embed(all.map((u) => embeddingText(titles.get(u.paper) ?? null, u)), "document");
const tables = allUnits().filter((u) => u.modality === "table");
const claims = loadClaimcheck(["train", "dev"]);
const atoms = claims.flatMap((c) => c.atoms.map((a) => ({ c, a }))).filter(({ a }) => a.evidence.some((g) => g.stance !== "NEUTRAL"));
const qVec = await e.embed(atoms.map(({ a }) => a.text), "query");
console.error(`setup ${Math.round(performance.now() - T0)} ms; ${atoms.length} atoms with bearing gold evidence`);
const dot = (x: number[], y: number[]) => x.reduce((s, v, i) => s + v * y[i], 0);
const n = (s: string) => normEvidence(s);
const overlap = (a: string, b: string) => { const A = contentWords(a), B = contentWords(b); let i = 0; for (const w of A) if (B.has(w)) i++; return i / Math.max(1, A.size); };
const IDENT = /\b(?:[A-Z]{2,}[\w-]*|[a-z]+[A-Z]\w*|[A-Za-z]+\d[\w.-]*|\d+[A-Za-z]+\w*|O\([^)]*\))/g;

type Row = { claimId: string; atomId: string; split: string; goldStance: string; denseRank: number | null; rerankRank: number | null | "not-run"; cause: string | null; attributes: string[] };
const rows: Row[] = [];
let partial = false, ceAtoms = 0;
for (const [i, { c, a }] of atoms.entries()) {
  const bearing = a.evidence.filter((g) => g.stance !== "NEUTRAL");
  const evid = bearing.flatMap((g) => g.evidence.map((x) => ({ paper: g.paper, pages: g.pages, x: n(x) })));
  const isGold = (u: (typeof all)[number]) => evid.some((g) => g.paper === u.paper && g.pages.some((p) => p >= u.pageStart && p <= u.pageEnd) && n(u.content).includes(g.x));
  const scope = c.scope === "corpus" ? null : new Set(c.scope);
  const ranked = all.map((u, j) => ({ u, s: dot(qVec[i], chunkVec[j]) })).filter((x) => !scope || scope.has(x.u.paper)).sort((x, y) => y.s - x.s);
  const gi = ranked.findIndex((x) => isGold(x.u));
  const denseRank = gi >= 0 ? gi + 1 : null;
  const inProse = all.some(isGold);
  const inTable = evid.some((g) => tables.some((t) => t.paper === g.paper && n(t.text).includes(g.x)));
  const halves = evid.some((g) => { const w = g.x.split(" "); if (w.length < 6) return false; const h1 = w.slice(0, Math.floor(w.length / 2)).join(" "), h2 = w.slice(Math.floor(w.length / 2)).join(" "); const c1 = all.findIndex((u) => u.paper === g.paper && n(u.content).includes(h1)), c2 = all.findIndex((u) => u.paper === g.paper && n(u.content).includes(h2)); return c1 >= 0 && c2 >= 0 && c1 !== c2; });
  const cause = denseRank !== null && denseRank <= 5 ? null
    : !inProse && !inTable && !halves ? "parser-extraction"
    : !inProse && inTable ? "table-retrieval"
    : !inProse && halves ? "chunk-boundary"
    : denseRank! > 30 ? "candidate-depth" : "ranking";
  const attributes: string[] = [];
  if (cause) {
    const goldPapers = new Set(bearing.map((g) => g.paper));
    const top5 = ranked.slice(0, 5);
    if (!goldPapers.has(ranked[0].u.paper)) attributes.push("wrong-paper");
    else if (top5.every((x) => goldPapers.has(x.u.paper))) attributes.push("right-paper-wrong-section");
    if (analyzeClaim(a.text).quantities.length) attributes.push("numeric");
    const goldChunk = gi >= 0 ? ranked[gi].u.content : evid.map((g) => g.x).join(" ");
    const ids = (a.text.match(IDENT) ?? []).filter((t) => n(goldChunk).includes(n(t)));
    if (ids.length) attributes.push("lexical-identifier");
    if (overlap(a.text, goldChunk) < 0.4) attributes.push("semantic-paraphrase");
    if (bearing[0].stance === "CONTRADICTS") attributes.push("contradicted-claim");
  }
  // Does a cross-encoder over the dense top 30 fix ranking misses? Only those are re-scored (checkpointed).
  let rerankRank: Row["rerankRank"] = "not-run";
  if (cause === "ranking") {
    const top30 = ranked.slice(0, 30);
    const key = createHash("sha256").update(JSON.stringify([ce.id, a.text, top30.map((x) => x.u.content)])).digest("hex");
    const file = `${CE_CACHE}/${key}.json`;
    let scores: number[] | null = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
    if (!scores && performance.now() - T0 < BUDGET_MS) { scores = await ce.score(a.text, top30.map((x) => x.u.content)); writeFileSync(file, JSON.stringify(scores)); ceAtoms++; }
    if (scores) { const order = top30.map((x, k) => ({ g: isGold(x.u), s: scores![k] })).sort((x, y) => y.s - x.s); rerankRank = order.findIndex((x) => x.g) + 1 || null; }
    else partial = true;
  }
  rows.push({ claimId: c.id, atomId: a.id, split: c.split, goldStance: bearing[0].stance, denseRank, rerankRank, cause, attributes });
  if ((i + 1) % 10 === 0 || i === atoms.length - 1) { const el = (performance.now() - T0) / 1000; console.error(`processed ${i + 1}/${atoms.length} | elapsed ${Math.floor(el / 60)}m ${Math.round(el % 60)}s | CE-scored atoms ${ceAtoms} | RSS ${Math.round(process.memoryUsage().rss / 1e6)} MB`); }
}

const tally = (rs: Row[], f: (r: Row) => string[]) => rs.flatMap(f).reduce<Record<string, number>>((m, k) => ((m[k] = (m[k] ?? 0) + 1), m), {});
const at = (rs: Row[], k: number) => +(rs.filter((r) => r.denseRank !== null && r.denseRank <= k).length / rs.length).toFixed(3);
const summary = (rs: Row[]) => {
  const misses = rs.filter((r) => r.cause);
  const ranking = rs.filter((r) => r.cause === "ranking" && typeof r.rerankRank !== "string");
  return {
    atoms: rs.length, denseRecall: { "@1": at(rs, 1), "@5": at(rs, 5), "@10": at(rs, 10), "@30": at(rs, 30) },
    missesAt5: misses.length, primaryCause: tally(misses, (r) => [r.cause!]), attributes: tally(misses, (r) => r.attributes),
    recallAt5ByGoldStance: Object.fromEntries(["SUPPORTS", "CONTRADICTS", "QUALIFIES"].map((s) => { const x = rs.filter((r) => r.goldStance === s); return [s, x.length ? { n: x.length, recallAt5: at(x, 5) } : null]; })),
    rankingMissesRecoveredByCeTop5: { scored: ranking.length, recovered: ranking.filter((r) => typeof r.rerankRank === "number" && r.rerankRank <= 5).length },
  };
};
const out = { retriever: "local bge-base-en-v1.5 over section_v1 prose (stand-in; production uses Gemini embeddings)", splits: "train+dev (test never loaded)", apiCalls: 0, partial, elapsedS: Math.round((performance.now() - T0) / 1000), train: summary(rows.filter((r) => r.split === "train")), dev: summary(rows.filter((r) => r.split === "dev")), rows };
mkdirSync("eval/results/m5", { recursive: true });
writeFileSync("eval/results/m5/retrieval-failures-train+dev.json", JSON.stringify(out, null, 1) + "\n");
console.log(JSON.stringify({ partial, elapsedS: out.elapsedS, train: out.train, dev: out.dev }, null, 1));
