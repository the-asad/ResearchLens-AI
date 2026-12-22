/**
 * Reusable evidence-engine stages (Milestone 5C). `ask()` (Research Chat) is a composition of these;
 * claim verification, paper comparison and insights reuse the retrieval/evidence stages WITHOUT the
 * answer-generation stages.
 *
 *   authorizeScope        store (RLS)            no LLM
 *   analyzeScopedQuery    pure                   no LLM
 *   embedQuery            embedding provider     embedding API (cached; never a generative LLM)
 *   retrieveCandidates    store + embedQuery     embedding API only
 *   rankCandidates        store (doc scores)     no LLM
 *   gradeCandidates       RerankFn               ** generative LLM ** (the relevance grader)
 *   selectEvidence        pure                   no LLM (deterministic sufficiency + selection)
 *   expandEvidence        store                  no LLM (neighbours + multimodal provenance)
 *   generateGroundedAnswer GenerateFn            ** generative LLM **
 *   validateGrounding     pure                   no LLM (citations + numeric fidelity)
 *
 * Every stage records into a shared `Trace` (the existing debug trace + timings + usage), so the
 * composed pipeline produces exactly the trace it produced before the refactor (pinned by
 * tests/rag/pipeline-characterization.test.ts).
 */
import { RETRIEVAL } from "./config";
import { estimateTokens } from "./chunker";
import { toPgVector, type EmbeddingProvider } from "./embeddings";
import { dedupeCandidates, reciprocalRankFusion } from "./retrieval";
import { assessCrossPaperSufficiency, assessSufficiency, selectEvidence as selectGraded, selectEvidenceDiverse } from "./sufficiency";
import { analyzeQuery, type QueryFeatures } from "./query-features";
import { isProviderOutage } from "../ai/errors";
import { capPerDocument, rankWithDocumentPrior, unscoredDocuments } from "./doc-ranking";
import { DOC_REP_VERSION } from "./doc-representation";
import { validateCitations, validateSentences, type ValidatedCitation } from "./citations";
import { createLruCache, normalizeQuery, scopedKey } from "./cache";
import type { Candidate, ChunkHit, EvidencePassageOut, RetrievalStore, ScopedDocument, Sufficiency } from "./types";
import type { DebugTrace, DocumentPriorStatus, GenerateFn, RerankFn, StageMeta } from "./pipeline";

// ---------------------------------------------------------------------------------------------------
// Trace
// ---------------------------------------------------------------------------------------------------
export type Trace = {
  debug: DebugTrace;
  timings: Record<string, number>;
  time<T>(name: string, fn: () => Promise<T>): Promise<T>;
  /** Account one LLM stage's provider usage (requests, skips, shared single-flight, fallbacks). */
  countLlm(m?: StageMeta): void;
  startedAt: number;
};

export function createTrace(input: { query: string; projectId: string; documentIds?: string[] | null }, embeddingModel: string): Trace {
  const timings: Record<string, number> = {};
  const debug: DebugTrace = {
    query: input.query,
    projectId: input.projectId,
    documentIds: input.documentIds ?? null,
    embeddingModel,
    denseStatus: "ok",
    dense: [],
    lexical: [],
    fused: [],
    rerankMode: "skipped",
    sufficiency: null,
    final: [],
    invalidCitations: [],
    timings,
    providers: {},
    usage: { embeddingCalls: 0, embeddingCacheHits: 0, rerankCalls: 0, rerankCacheHits: 0, llmRequests: 0, llmSkipped: 0, llmShared: 0, fallbacks: 0 },
  };
  return {
    debug,
    timings,
    startedAt: performance.now(),
    async time(name, fn) {
      const t0 = performance.now();
      try {
        return await fn();
      } finally {
        timings[name] = Math.round(performance.now() - t0);
      }
    },
    countLlm(m) {
      if (!m || m.provider === "local") return; // local models make no API calls
      if (m.shared) {
        debug.usage.llmShared++; // joined another request's call: no provider request of its own
        return;
      }
      const attempts = m.attempts ?? [];
      debug.usage.llmRequests += attempts.filter((a) => !a.includes(":skipped")).length || 1;
      debug.usage.llmSkipped += attempts.filter((a) => a.includes(":skipped")).length;
      if (m.fallbackUsed) debug.usage.fallbacks++;
    },
  };
}

const round = (n: number, d = 4) => {
  const f = 10 ** d;
  return Math.round(n * f) / f;
};

// ---------------------------------------------------------------------------------------------------
// 1. Scope authorisation — before any retrieval. No LLM.
// ---------------------------------------------------------------------------------------------------
export type AuthorizedScope = {
  projectId: string;
  /** Explicit document filter (null = whole project). */
  documentIds: string[] | null;
  /** Ready documents in scope. */
  documents: ScopedDocument[];
  titles: Map<string, ScopedDocument>;
  authorised: Set<string>;
};
export type ScopeResult = { ok: true; scope: AuthorizedScope } | { ok: false; status: "no_scope" | "no_documents"; message: string };

export async function authorizeScope(store: RetrievalStore, input: { projectId: string; documentIds?: string[] | null }, trace: Trace): Promise<ScopeResult> {
  const docs = await trace.time("scope_ms", () => store.scope(input.projectId));
  if (!docs) return { ok: false, status: "no_scope", message: "That project was not found." };
  const ready = docs.filter((d) => d.status === "ready");
  let documentIds: string[] | null = null;
  if (input.documentIds?.length) {
    const allowed = new Set(ready.map((d) => d.id));
    if (!input.documentIds.every((id) => allowed.has(id))) {
      return { ok: false, status: "no_scope", message: "One or more selected documents are not available in this project." };
    }
    documentIds = input.documentIds;
  }
  if (ready.length === 0) return { ok: false, status: "no_documents", message: "No processed papers in this project yet. Process a paper first." };
  const documents = documentIds ? ready.filter((d) => documentIds!.includes(d.id)) : ready;
  return {
    ok: true,
    scope: { projectId: input.projectId, documentIds, documents, titles: new Map(documents.map((d) => [d.id, d])), authorised: new Set(documents.map((d) => d.id)) },
  };
}

// ---------------------------------------------------------------------------------------------------
// 2. Query analysis — deterministic. Cross-paper handling only when the scope holds ≥ 2 papers.
// ---------------------------------------------------------------------------------------------------
export function analyzeScopedQuery(query: string, scope: AuthorizedScope, trace?: Trace): QueryFeatures {
  const analysed = analyzeQuery(query);
  const features = { ...analysed, multiPaper: analysed.multiPaper && scope.authorised.size >= 2 };
  if (trace) trace.debug.queryAnalysis = { kind: features.kind, multiPaper: features.multiPaper };
  return features;
}

// ---------------------------------------------------------------------------------------------------
// 3. Query embedding — embedding provider only (owner-scoped cache when the embedder is cached).
// ---------------------------------------------------------------------------------------------------
export async function embedQuery(embedder: EmbeddingProvider, query: string, trace: Trace): Promise<string> {
  const stats = (embedder as { stats?: { misses: number; l1Hits: number; l2Hits: number } }).stats;
  const before = stats ? { m: stats.misses, h: stats.l1Hits + stats.l2Hits } : null;
  const vector = await trace.time("embed_query_ms", () => embedder.embedQuery(query));
  if (stats && before) {
    trace.debug.usage.embeddingCalls += stats.misses - before.m;
    trace.debug.usage.embeddingCacheHits += stats.l1Hits + stats.l2Hits - before.h;
  } else trace.debug.usage.embeddingCalls++;
  return toPgVector(vector);
}

// ---------------------------------------------------------------------------------------------------
// 4. Candidate retrieval — dense first; lexical ONLY as a fallback (ADR 0011/0012). No LLM.
// ---------------------------------------------------------------------------------------------------
export type RetrievedCandidates = { denseHits: (ChunkHit & { similarity: number })[]; lexicalHits: (ChunkHit & { rank: number })[]; queryVector: string | null };

export async function retrieveCandidates(deps: { store: RetrievalStore; embedder: EmbeddingProvider }, query: string, scope: AuthorizedScope, trace: Trace): Promise<RetrievedCandidates> {
  let queryVector: string | null = null;
  const dense = await trace.time("dense_ms", async () => {
    try {
      queryVector = await embedQuery(deps.embedder, query, trace);
      return await deps.store.dense({ embedding: queryVector, projectId: scope.projectId, model: deps.embedder.model, documentIds: scope.documentIds, k: RETRIEVAL.DENSE_K });
    } catch {
      trace.debug.denseStatus = "unavailable";
      return [];
    }
  });
  // Defence in depth: drop anything outside the authorised scope (should never happen).
  const inScope = <T extends { document_id: string }>(rows: T[]) => rows.filter((r) => scope.authorised.has(r.document_id));
  const denseHits = inScope(dense);
  const lexicalHits = denseHits.length
    ? []
    : inScope(await trace.time("lexical_ms", () => deps.store.lexical({ query, projectId: scope.projectId, documentIds: scope.documentIds, k: RETRIEVAL.LEXICAL_K })));
  trace.debug.dense = denseHits.map((h, i) => ({ chunkId: h.chunk_id, rank: i + 1, similarity: round(h.similarity), page: h.page_start, section: h.section_title }));
  trace.debug.lexical = lexicalHits.map((h, i) => ({ chunkId: h.chunk_id, rank: i + 1, score: round(h.rank), page: h.page_start, section: h.section_title }));
  return { denseHits, lexicalHits, queryVector };
}

// ---------------------------------------------------------------------------------------------------
// 5. Ranking — document prior (single-paper intent, full coverage only) or per-paper cap
//    (multi-paper intent); lexical fallback order otherwise. Dedupe. No LLM.
// ---------------------------------------------------------------------------------------------------
export async function rankCandidates(
  deps: { store: RetrievalStore; embedder: EmbeddingProvider },
  retrieved: RetrievedCandidates,
  features: QueryFeatures,
  scope: AuthorizedScope,
  trace: Trace,
): Promise<Candidate[]> {
  const { debug } = trace;
  let ordered: Candidate[];
  if (retrieved.denseHits.length) {
    const scored = retrieved.denseHits.map((h, i) => {
      const { similarity, ...rest } = h;
      return { item: { ...rest, dense: { rank: i + 1, similarity }, rrf: 0, fusedRank: 0 } as Candidate, doc: h.document_id, score: similarity };
    });
    if (features.multiPaper) {
      ordered = capPerDocument(scored, RETRIEVAL.MULTI_PAPER_DOC_CAP, 10).map((x) => x.item);
      debug.ranking = "dense+doc-cap";
    } else {
      // Document prior (ADR 0011). Only vectors from the query's embedding model AND the current
      // document-representation version count. Applied only with full coverage: every candidate paper
      // must have a valid score — otherwise plain dense order, unchanged. Never generated at query time.
      let docScores = new Map<string, number>();
      let priorStatus: DocumentPriorStatus = "unavailable";
      const queryVector = retrieved.queryVector;
      if (deps.store.documentScores && queryVector) {
        try {
          const rows = await trace.time("doc_scores_ms", () => deps.store.documentScores!({ embedding: queryVector, projectId: scope.projectId, model: deps.embedder.model, documentIds: scope.documentIds }));
          docScores = new Map(
            rows.filter((r) => scope.authorised.has(r.document_id) && r.model === deps.embedder.model && r.rep_version === DOC_REP_VERSION).map((r) => [r.document_id, r.similarity]),
          );
          priorStatus = "incomplete-coverage";
        } catch {
          docScores = new Map(); // degrade to plain dense ranking, never fail the question
          priorStatus = "error";
        }
      }
      const unscored = unscoredDocuments(scored, docScores);
      const usePrior = priorStatus !== "error" && docScores.size >= 2 && unscored.size === 0;
      if (usePrior) priorStatus = "applied";
      else if (priorStatus === "incomplete-coverage" && unscored.size === 0) priorStatus = "single-document";
      ordered = usePrior ? rankWithDocumentPrior(scored, docScores, RETRIEVAL.DOC_PRIOR_BETA).map((x) => x.item) : scored.map((x) => x.item);
      debug.ranking = usePrior ? "dense+doc-prior" : "dense";
      debug.documentsScored = docScores.size;
      debug.documentPrior = priorStatus;
      if (unscored.size) debug.documentsUnscored = unscored.size;
    }
  } else {
    ordered = reciprocalRankFusion([], retrieved.lexicalHits);
    debug.ranking = "lexical-fallback";
  }
  const ranked = dedupeCandidates(ordered);
  ranked.forEach((c, i) => (c.fusedRank = i + 1));
  writeRankedDebug(ranked, trace);
  return ranked;
}

/** (Re)write the ranked-candidate table of the trace (after ranking and again after grading). */
export function writeRankedDebug(ranked: Candidate[], trace: Trace) {
  trace.debug.fused = ranked.map((c) => ({
    chunkId: c.chunk_id,
    fusedRank: c.fusedRank,
    rrf: round(c.rrf, 5),
    denseRank: c.dense?.rank,
    lexicalRank: c.lexical?.rank,
    grade: c.rerank?.grade,
    page: c.page_start,
    section: c.section_title,
  }));
}

// ---------------------------------------------------------------------------------------------------
// 6. Relevance grading — ** calls the generative LLM grader ** (RerankFn). Mutates candidates with
//    `rerank.grade`. Per-user rerank cache.
// ---------------------------------------------------------------------------------------------------
export const RERANK_CHAR_BUDGET = 18_000;
/** Per-instance rerank cache (keys include the user scope, project and reranker version). */
const rerankCache = createLruCache<{ grades: Record<string, number>; meta: StageMeta }>(300, 30 * 60 * 1000);
export function clearRerankCache() {
  rerankCache.clear();
}
export type GradeOutcome = { mode: "llm_grader" } | { mode: "fusion_fallback"; providerOutage: boolean };

export async function gradeCandidates(
  deps: { rerank?: RerankFn; rerankerId?: string; cacheScope?: string },
  query: string,
  pool: Candidate[],
  scope: AuthorizedScope,
  trace: Trace,
): Promise<GradeOutcome> {
  if (!deps.rerank) {
    trace.debug.rerankMode = "fusion_fallback";
    return { mode: "fusion_fallback", providerOutage: false };
  }
  try {
    const ids = pool.map((_, i) => `C${i + 1}`);
    // Budget passage text across candidates (~18k chars ≈ 4.5k tokens) so the grader request also
    // fits the smallest fallback model's limits (Groq free tier: 8k tokens/min).
    const perPassage = Math.min(2400, Math.floor(RERANK_CHAR_BUDGET / Math.max(1, pool.length)));
    const candidates = pool.map((c, i) => ({ id: ids[i], title: scope.titles.get(c.document_id)?.title ?? "Untitled", section: c.section_title, page: c.page_start, text: c.content.slice(0, perPassage) }));
    const rKey = deps.cacheScope
      ? scopedKey([deps.cacheScope, scope.projectId, deps.rerankerId ?? "default", normalizeQuery(query), ...pool.map((c) => `${c.chunk_id}:${scopedKey([c.content])}`)])
      : null;
    const cachedRerank = rKey ? rerankCache.get(rKey) : undefined;
    const { grades, meta } = cachedRerank ?? (await trace.time("rerank_ms", () => deps.rerank!(query, candidates)));
    if (cachedRerank) trace.debug.usage.rerankCacheHits++;
    else {
      trace.debug.usage.rerankCalls++;
      trace.countLlm(meta);
      if (rKey) rerankCache.set(rKey, { grades, meta });
    }
    trace.debug.providers.rerank = meta;
    trace.debug.rerankMode = "llm_grader";
    pool.forEach((c, i) => (c.rerank = { grade: clampGrade(grades[ids[i]]) }));
    return { mode: "llm_grader" };
  } catch (err) {
    // Grader unavailable: fusion order. If NO provider is reachable (outage, not a rejected output),
    // generation would only spend a second stage deadline on the same dead providers (M5B).
    trace.debug.rerankMode = "fusion_fallback";
    return { mode: "fusion_fallback", providerOutage: isProviderOutage(err) };
  }
}

function clampGrade(g: unknown) {
  const n = typeof g === "number" ? Math.round(g) : 0;
  return Math.max(0, Math.min(3, n));
}

// ---------------------------------------------------------------------------------------------------
// 7. Evidence selection + sufficiency — deterministic rules over grades. No LLM.
// ---------------------------------------------------------------------------------------------------
export type Selection = { sufficiency: Sufficiency; selected: Candidate[] };

export function selectEvidence(pool: Candidate[], features: QueryFeatures, grade: GradeOutcome, trace: Trace): Selection {
  let out: Selection;
  if (grade.mode === "llm_grader") {
    if (features.multiPaper) {
      const cross = assessCrossPaperSufficiency(pool);
      trace.debug.queryAnalysis = { kind: features.kind, multiPaper: true, evidenceDocuments: cross.documents };
      out = { sufficiency: cross.sufficiency, selected: selectEvidenceDiverse(pool, RETRIEVAL.FINAL_K) };
    } else {
      out = { sufficiency: assessSufficiency(pool), selected: selectGraded(pool, RETRIEVAL.FINAL_K) };
    }
  } else {
    // Sufficiency is unknown without grades: WEAK, and the generator must abstain if unsupported.
    out = { sufficiency: "WEAK", selected: pool.slice(0, RETRIEVAL.FINAL_K) };
  }
  trace.debug.sufficiency = out.sufficiency;
  return out;
}

// ---------------------------------------------------------------------------------------------------
// 8. Evidence expansion + provenance — neighbours (same document AND section, budgeted) and
//    multimodal provenance (content type, derivation, cells, bbox, OCR confidence). No LLM.
// ---------------------------------------------------------------------------------------------------
export async function expandEvidence(store: RetrievalStore, selected: Candidate[], pool: Candidate[], scope: AuthorizedScope, trace: Trace): Promise<EvidencePassageOut[]> {
  const evidence = await trace.time("expand_ms", () => buildEvidence(store, selected, pool, scope.titles));
  if (store.details && evidence.length) {
    const det = new Map((await store.details(evidence.map((e) => e.chunkId))).map((d) => [d.chunk_id, d]));
    for (const e of evidence) {
      const d = det.get(e.chunkId);
      if (d) Object.assign(e, { contentType: d.content_type, derivation: d.derivation, structured: d.structured, bbox: d.bbox, hasAsset: d.has_asset, confidence: d.confidence });
    }
  }
  trace.debug.final = evidence.map((e) => ({
    evidenceId: e.evidenceId,
    chunkId: e.chunkId,
    role: e.role,
    grade: e.grade,
    pages: e.pageStart === e.pageEnd ? `${e.pageStart}` : `${e.pageStart}-${e.pageEnd}`,
    section: e.section,
  }));
  return evidence;
}

/**
 * Turn selected chunks into evidence passages. A neighbour (±1 chunk, same document AND same
 * section) is added only when the selected chunk is short (< 200 tokens) or the neighbour was
 * itself graded relevant-ish (≥ 1) — never blindly. Total size is capped by a token budget and
 * passages are ordered in reading order so the generator sees coherent context.
 */
async function buildEvidence(store: RetrievalStore, selected: Candidate[], pool: Candidate[], titles: Map<string, ScopedDocument>): Promise<EvidencePassageOut[]> {
  type P = { hit: Candidate | (Omit<Candidate, "rrf" | "fusedRank"> & { rrf?: number }); role: "primary" | "context" };
  const chosen = new Map<string, P>();
  for (const c of selected) chosen.set(c.chunk_id, { hit: c, role: "primary" });

  let budget = RETRIEVAL.MAX_EVIDENCE_TOKENS - selected.reduce((n, c) => n + estimateTokens(c.content), 0);
  let expansions = 0;
  const poolGrade = new Map(pool.map((c) => [`${c.document_id}:${c.chunk_index}`, c.rerank?.grade ?? -1]));

  for (const c of selected.slice(0, 3)) {
    if (expansions >= RETRIEVAL.MAX_EXPANSIONS || budget <= 0) break;
    const neighbors = await store.neighbors(c.document_id, [c.chunk_index - 1, c.chunk_index + 1]);
    for (const n of neighbors) {
      if (chosen.has(n.chunk_id) || n.section_title !== c.section_title) continue;
      const short = estimateTokens(c.content) < 200;
      const relevant = (poolGrade.get(`${n.document_id}:${n.chunk_index}`) ?? -1) >= 1;
      const cost = n.token_count ?? estimateTokens(n.content);
      if (!(short || relevant) || cost > budget || expansions >= RETRIEVAL.MAX_EXPANSIONS) continue;
      chosen.set(n.chunk_id, { hit: { ...n, rrf: 0 } as P["hit"], role: "context" });
      budget -= cost;
      expansions++;
    }
  }

  const ordered = [...chosen.values()].sort(
    (a, b) => a.hit.document_id.localeCompare(b.hit.document_id) || a.hit.chunk_index - b.hit.chunk_index,
  );
  return dedupeCandidates(ordered.map((p) => ({ ...p, content: p.hit.content }))).map((p, i) => ({
    evidenceId: `E${i + 1}`,
    chunkId: p.hit.chunk_id,
    documentId: p.hit.document_id,
    documentTitle: titles.get(p.hit.document_id)?.title ?? "Untitled",
    pageStart: p.hit.page_start,
    pageEnd: p.hit.page_end,
    section: p.hit.section_title,
    content: p.hit.content,
    role: p.role,
    grade: "rerank" in p.hit ? p.hit.rerank?.grade : undefined,
  }));
}

// ---------------------------------------------------------------------------------------------------
// 9. Grounded generation — ** calls the generative LLM ** (GenerateFn). Null = every provider failed.
// ---------------------------------------------------------------------------------------------------
export async function generateGroundedAnswer(generate: GenerateFn, query: string, evidence: EvidencePassageOut[], sufficiency: Sufficiency, trace: Trace) {
  try {
    const gen = await trace.time("generate_ms", () => generate(query, evidence, sufficiency));
    trace.debug.providers.generate = gen.meta;
    trace.countLlm(gen.meta);
    return gen;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------------------------------
// 10. Grounding validation — deterministic: every kept sentence cites supplied, in-scope evidence
//     with page metadata, and every number it states appears in a cited passage. No LLM.
// ---------------------------------------------------------------------------------------------------
export type GroundingOutcome =
  | { status: "answered"; text: string; citations: ValidatedCitation[] }
  | { status: "insufficient"; reason: "model_declined" | "no_valid_citations" };

export function validateGrounding(gen: Awaited<ReturnType<GenerateFn>>, evidence: EvidencePassageOut[], scope: AuthorizedScope, trace: Trace): GroundingOutcome {
  const citedIds = gen.sentences
    ? [...new Set(gen.sentences.flatMap((x) => x.evidenceIds))]
    : [...new Set([...gen.answer.matchAll(/E\d{1,3}/g)].map((m) => m[0]))];
  if (!gen.answerable) {
    trace.debug.generation = { answerable: false, citedIds, abstainReason: "model_declined" };
    return { status: "insufficient", reason: "model_declined" };
  }
  const checked = gen.sentences
    ? validateSentences(gen.sentences, evidence, scope.authorised)
    : { ...validateCitations(gen.answer, evidence, scope.authorised), droppedSentences: undefined, numericViolations: undefined };
  trace.debug.invalidCitations = checked.invalid;
  if (checked.citations.length === 0 || !checked.text.trim()) {
    // An "answer" with no verifiable citation is not evidence-grounded: abstain.
    trace.debug.generation = { answerable: true, citedIds, droppedSentences: checked.droppedSentences, numericViolations: checked.numericViolations, abstainReason: "no_valid_citations" };
    return { status: "insufficient", reason: "no_valid_citations" };
  }
  trace.debug.generation = { answerable: true, citedIds, droppedSentences: checked.droppedSentences, numericViolations: checked.numericViolations };
  return { status: "answered", text: checked.text, citations: checked.citations };
}

// ---------------------------------------------------------------------------------------------------
// Composite for non-chat consumers (claim verification, comparison, insights): retrieval and ranking
// only — never grades, never generates. Returns the authorised scope with the ranked candidates.
// ---------------------------------------------------------------------------------------------------
export type RetrievalOnlyResult =
  | { ok: true; scope: AuthorizedScope; features: QueryFeatures; ranked: Candidate[]; trace: Trace }
  | { ok: false; status: "no_scope" | "no_documents"; message: string; trace: Trace };

export async function retrieveRanked(
  deps: { store: RetrievalStore; embedder: EmbeddingProvider },
  input: { query: string; projectId: string; documentIds?: string[] | null },
): Promise<RetrievalOnlyResult> {
  const trace = createTrace(input, deps.embedder.model);
  const scoped = await authorizeScope(deps.store, input, trace);
  if (!scoped.ok) return { ...scoped, trace };
  const features = analyzeScopedQuery(input.query, scoped.scope, trace);
  const retrieved = await retrieveCandidates(deps, input.query, scoped.scope, trace);
  const ranked = await rankCandidates(deps, retrieved, features, scoped.scope, trace);
  return { ok: true, scope: scoped.scope, features, ranked, trace };
}
