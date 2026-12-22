/**
 * Research Chat pipeline (framework-free; dependencies injected), composed from the reusable
 * evidence-engine stages in ./stages.ts:
 *
 *   authorizeScope → analyzeScopedQuery → retrieveCandidates (embedQuery, dense; lexical fallback)
 *   → rankCandidates (document prior / per-paper cap) → gradeCandidates (LLM grader)
 *   → selectEvidence (deterministic sufficiency) → expandEvidence (neighbours + provenance)
 *   → generateGroundedAnswer (LLM) → validateGrounding (citations + numeric fidelity)
 *
 * Abstains when evidence is insufficient instead of letting the model answer from general
 * knowledge. Produces a debug trace containing only the caller's own (RLS-scoped) data.
 */
import { RETRIEVAL } from "./config";
import type { EmbeddingProvider } from "./embeddings";
import type { CitedSentence, ValidatedCitation } from "./citations";
import type { Candidate, EvidencePassageOut, RetrievalStore, Sufficiency } from "./types";
import {
  analyzeScopedQuery, authorizeScope, clearRerankCache, createTrace, expandEvidence, generateGroundedAnswer,
  gradeCandidates, rankCandidates, retrieveCandidates, selectEvidence, validateGrounding, writeRankedDebug,
} from "./stages";

export { RERANK_CHAR_BUDGET } from "./stages";

export function clearRagCaches() {
  clearRerankCache();
}

/** API / model usage for one question (shown in debug and evaluation output). */
export type Usage = {
  embeddingCalls: number;
  embeddingCacheHits: number;
  rerankCalls: number;
  rerankCacheHits: number;
  llmRequests: number; // provider HTTP requests actually made (incl. failed attempts)
  llmSkipped: number; // attempts skipped because a model was known-unavailable
  llmShared: number; // stages that joined an identical in-flight request (no provider call of their own)
  fallbacks: number;
};

const UNAVAILABLE_MESSAGE = "The answer generator is temporarily unavailable. The retrieved evidence is shown below.";

export const ABSTENTION_MESSAGE =
  "I couldn't find sufficient evidence in the selected research papers to answer this reliably.";

/** Non-sensitive provider metadata for one LLM stage. */
export type StageMeta = {
  requestedProvider?: string; requestedModel?: string; provider: string; model: string; fallbackUsed: boolean; latencyMs: number; attempts?: string[];
  /** This stage joined an identical in-flight request (single-flight): it made no provider call of its own. */
  shared?: boolean;
};

export type RerankFn = (query: string, candidates: { id: string; title: string; section: string | null; page: number | null; text: string }[]) => Promise<{
  grades: Record<string, number>;
  meta: StageMeta;
}>;

export type GenerateFn = (query: string, evidence: EvidencePassageOut[], sufficiency: Sufficiency) => Promise<{
  answerable: boolean;
  /** Free-text answer with inline [E#] markers (legacy / fallback form). */
  answer: string;
  /** Preferred: per-sentence structured citations. When present, it is the source of truth. */
  sentences?: CitedSentence[];
  meta: StageMeta;
}>;

export type AskInput = {
  query: string;
  projectId: string;
  documentIds?: string[] | null;
  /** Retrieval-only mode (evaluation): skip rerank + generation. */
  retrievalOnly?: boolean;
  /** Skip generation but still rerank (evaluation of the full ranking stack). */
  skipGeneration?: boolean;
};

/** applied · single-document (≤1 scored paper, nothing to discriminate) · incomplete-coverage (a candidate paper has no valid vector) · unavailable (no scoring) · error (scoring failed). */
export type DocumentPriorStatus = "applied" | "single-document" | "incomplete-coverage" | "unavailable" | "error";

export type DebugTrace = {
  query: string;
  projectId: string;
  documentIds: string[] | null;
  embeddingModel: string;
  denseStatus: "ok" | "unavailable";
  dense: { chunkId: string; rank: number; similarity: number; page: number | null; section: string | null }[];
  lexical: { chunkId: string; rank: number; score: number; page: number | null; section: string | null }[];
  fused: { chunkId: string; fusedRank: number; rrf: number; denseRank?: number; lexicalRank?: number; grade?: number; page: number | null; section: string | null }[];
  rerankMode: "llm_grader" | "fusion_fallback" | "skipped";
  sufficiency: Sufficiency | null;
  /** Deterministic query analysis (no LLM): drives cross-paper selection. */
  queryAnalysis?: { kind: string; multiPaper: boolean; evidenceDocuments?: number };
  /** Which ranking path ran (ADR 0011/0012). */
  ranking?: "dense" | "dense+doc-prior" | "dense+doc-cap" | "lexical-fallback";
  documentsScored?: number;
  /** Candidate papers without a valid document vector (the prior is then skipped). */
  documentsUnscored?: number;
  /** Every AI provider was unreachable during grading; generation was skipped (evidence still returned). */
  providerOutage?: boolean;
  /** Why the document prior did or did not run (single-paper path only). */
  documentPrior?: DocumentPriorStatus;
  final: { evidenceId: string; chunkId: string; role: string; grade?: number; pages: string; section: string | null }[];
  invalidCitations: string[];
  /** What the generator returned before validation (no text): helps diagnose false abstentions. */
  generation?: { answerable: boolean; citedIds: string[]; droppedSentences?: number; numericViolations?: number; abstainReason?: "model_declined" | "no_valid_citations" };
  timings: Record<string, number>;
  providers: Record<string, StageMeta>;
  usage: Usage;
};

export type AskResult = {
  status: "answered" | "insufficient" | "unavailable" | "no_scope" | "no_documents";
  answer: string;
  sufficiency: Sufficiency | null;
  citations: ValidatedCitation[];
  evidence: EvidencePassageOut[];
  /** Fused candidates in rank order (used by the evaluation harness). */
  ranked: Candidate[];
  debug: DebugTrace;
};

export async function ask(
  deps: {
    store: RetrievalStore;
    embedder: EmbeddingProvider;
    rerank?: RerankFn;
    /** Identifies the reranker implementation/version for cache keys. */
    rerankerId?: string;
    generate?: GenerateFn;
    /** Tenant scope for caches (user id). Without it, nothing is cached. */
    cacheScope?: string;
    log?: (e: Record<string, unknown>) => void;
  },
  input: AskInput,
): Promise<AskResult> {
  // Research Chat = a composition of the reusable evidence-engine stages (./stages.ts).
  const trace = createTrace(input, deps.embedder.model);
  const { debug, timings } = trace;
  const result = (r: Omit<AskResult, "debug">): AskResult => {
    timings.total_ms = Math.round(performance.now() - trace.startedAt);
    deps.log?.({ event: "rag.ask", status: r.status, sufficiency: r.sufficiency, candidates: debug.fused.length, final: debug.final.length, ...timings });
    return { ...r, debug };
  };
  const empty = { citations: [], evidence: [] };

  // 1. Authorisation of scope — before any retrieval. Unknown/foreign project → nothing.
  const scoped = await authorizeScope(deps.store, input, trace);
  if (!scoped.ok) return result({ status: scoped.status, answer: scoped.message, sufficiency: null, ...empty, ranked: [] });
  const { scope } = scoped;

  // 2–5. Query analysis, dense-first retrieval (lexical fallback), document-aware ranking.
  const features = analyzeScopedQuery(input.query, scope, trace);
  const retrieved = await retrieveCandidates(deps, input.query, scope, trace);
  const ranked = await rankCandidates(deps, retrieved, features, scope, trace);
  if (input.retrievalOnly || ranked.length === 0) {
    const none = ranked.length === 0;
    return result({ status: none ? "insufficient" : "answered", answer: none ? ABSTENTION_MESSAGE : "", sufficiency: none ? "INSUFFICIENT" : null, ...empty, ranked });
  }

  // 6–7. LLM relevance grading of a bounded pool, then deterministic sufficiency + selection.
  const pool = ranked.slice(0, RETRIEVAL.RERANK_CANDIDATES);
  const graded = await gradeCandidates(deps, input.query, pool, scope, trace);
  const { sufficiency, selected } = selectEvidence(pool, features, graded, trace);
  writeRankedDebug(ranked, trace);
  if (sufficiency === "INSUFFICIENT") return result({ status: "insufficient", answer: ABSTENTION_MESSAGE, sufficiency, ...empty, ranked });

  // 8. Controlled neighbour expansion + multimodal provenance.
  const evidence = await expandEvidence(deps.store, selected, pool, scope, trace);
  if (input.skipGeneration || !deps.generate) return result({ status: "answered", answer: "", sufficiency, citations: [], evidence, ranked });
  if (graded.mode === "fusion_fallback" && graded.providerOutage) {
    debug.providerOutage = true;
    return result({ status: "unavailable", answer: UNAVAILABLE_MESSAGE, sufficiency, citations: [], evidence, ranked });
  }

  // 9–10. Grounded generation, then programmatic citation + numeric validation.
  const gen = await generateGroundedAnswer(deps.generate, input.query, evidence, sufficiency, trace);
  // Every generation provider failed: do not fabricate an answer; return the evidence found.
  if (!gen) return result({ status: "unavailable", answer: UNAVAILABLE_MESSAGE, sufficiency, citations: [], evidence, ranked });
  const grounded = validateGrounding(gen, evidence, scope, trace);
  if (grounded.status === "insufficient") return result({ status: "insufficient", answer: ABSTENTION_MESSAGE, sufficiency, citations: [], evidence, ranked });
  return result({ status: "answered", answer: grounded.text, sufficiency, citations: grounded.citations, evidence, ranked });
}
