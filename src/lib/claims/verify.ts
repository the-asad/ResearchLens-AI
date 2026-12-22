/**
 * Claim verification orchestration (Milestone 5C engine; used by the Verify Claim feature since M5E
 * through src/lib/verify — never directly by UI code).
 *
 *   verifyClaim: decompose (validated) → retrieve evidence per atom (RAG stages, no grader, no
 *   generator) → enforce provenance → classify stance (injected, model-agnostic) → evidence matrix
 *   (paper-level positions) → deterministic atom verdicts → conjunction → structured result.
 *
 * Every dependency is injected; nothing here calls a generative model unless the injected decomposer
 * or stance classifier declares that it does. The default stance classifier is ABSENT on purpose: with
 * no approved classifier the result is `stance_unavailable` rather than a fake verdict.
 */
import { retrieveRanked } from "../rag/stages";
import type { EmbeddingProvider } from "../rag/embeddings";
import type { RetrievalStore } from "../rag/types";
import { decompose, type Decomposer } from "./decomposition";
import { fromCandidate, requireProvenance } from "./evidence";
import { buildEvidenceMatrix } from "./matrix";
import { assessStances, type StanceClassifier } from "./stance";
import { deriveAtomVerdict, deriveClaimVerdict, PROVISIONAL_VERDICT_CONFIG, type VerdictConfig } from "./verdict";
import type { AtomicClaim, ClaimVerificationResult, EvidenceAssessment, EvidenceUnit, OriginalClaim, RetrievalInfo } from "./model";

/** Retrieves provenance-complete evidence for one atom within the claim's authorised scope. */
export type EvidenceRetriever = (atom: AtomicClaim, claim: OriginalClaim) => Promise<{ ok: true; units: Partial<EvidenceUnit>[]; info?: RetrievalInfo } | { ok: false; status: "no_scope" | "no_documents" }>;

/**
 * Optional claim-specific reranking of an atom's retrieved evidence (ADR 0015). The measured local
 * cross-encoder is too slow on CPU (14–28 s/query), so production runs with NO reranker; any reranker
 * plugged in here may only reorder/trim the units it is given — it cannot add evidence.
 */
export type ClaimReranker = { id: string; rerank(atom: AtomicClaim, units: EvidenceUnit[]): Promise<EvidenceUnit[]> };

/**
 * Retriever built on the shared RAG stages (authorize → analyze → retrieve → rank). The atom's
 * proposition is the query; scope comes from the claim and is enforced by RLS + the scope stage.
 * No relevance grader and no generator are involved. `topK` is provisional (not tuned).
 */
export function createStagesRetriever(deps: { store: RetrievalStore; embedder: EmbeddingProvider }, opts: { topK?: number } = {}): EvidenceRetriever {
  const topK = opts.topK ?? 8;
  return async (atom, claim) => {
    const r = await retrieveRanked(deps, { query: atom.proposition, projectId: claim.projectId, documentIds: claim.documentIds });
    if (!r.ok) return { ok: false, status: r.status };
    // The same chunk can surface twice (e.g. dense and lexical): one passage = one assessment.
    const seen = new Set<string>();
    const unique = r.ranked.filter((c) => (seen.has(c.chunk_id) ? false : (seen.add(c.chunk_id), true)));
    const top = unique.slice(0, topK);
    const t0 = performance.now();
    const details = deps.store.details && top.length ? new Map((await deps.store.details(top.map((c) => c.chunk_id))).map((d) => [d.chunk_id, d])) : new Map();
    const detailsMs = Math.round(performance.now() - t0);
    const method = r.trace.debug.ranking ?? "dense";
    const d = r.trace.debug;
    const info: RetrievalInfo = {
      mode: method, candidates: r.ranked.length, kept: top.length, duplicatesRemoved: r.ranked.length - unique.length,
      embeddingCalls: d.usage.embeddingCalls, embeddingCacheHits: d.usage.embeddingCacheHits, denseStatus: d.denseStatus,
      timings: { ...Object.fromEntries(Object.entries(r.trace.timings).map(([k, v]) => [k, Math.round(v)])), details_ms: detailsMs },
      ...(d.documentPrior ? { documentPrior: typeof d.documentPrior === "string" ? d.documentPrior : JSON.stringify(d.documentPrior).slice(0, 120) } : {}),
    };
    return { ok: true, units: top.map((c) => fromCandidate(c, r.scope.titles, method, details.get(c.chunk_id))), info };
  };
}

export type VerifyDeps = {
  decomposer: Decomposer;
  retrieve: EvidenceRetriever;
  /** Injected; there is deliberately no default. */
  stance?: StanceClassifier;
  verdictConfig?: VerdictConfig;
  /** Recorded with the result; numeric matching policy for future numeric stance rules. */
  tolerancePolicy?: string;
  /** What to do when decomposition is unsafe: verify the whole claim as one atom, or stop. */
  onUnsafeDecomposition?: "verify_whole_claim" | "stop";
  /** Optional claim reranker (off in production — ADR 0015). A failing reranker keeps retrieval order. */
  rerank?: ClaimReranker;
  /** Injected clock for deterministic tests. */
  now?: () => number;
};

export async function verifyClaim(deps: VerifyDeps, claim: OriginalClaim): Promise<ClaimVerificationResult> {
  const cfg = deps.verdictConfig ?? PROVISIONAL_VERDICT_CONFIG;
  const now = deps.now ?? (() => performance.now());
  const timings: Record<string, number> = {};
  const timed = async <T>(name: string, fn: () => Promise<T>): Promise<T> => {
    const t0 = now();
    try {
      return await fn();
    } finally {
      timings[name] = Math.round((timings[name] ?? 0) + now() - t0);
    }
  };
  const decomposition = await timed("decomposition", () => decompose(claim, deps.decomposer));
  const config = {
    verdictConfigVersion: cfg.version, stanceClassifier: deps.stance ? `${deps.stance.id}@${deps.stance.version}` : "none", decomposer: decomposition.decomposer,
    tolerancePolicy: deps.tolerancePolicy ?? "undecided", reranker: deps.rerank ? deps.rerank.id : "off",
  };
  const warnings: string[] = [];
  const traceAtoms: ClaimVerificationResult["trace"]["atoms"] = [];
  const base = { original: claim, decomposition, config, atomVerdicts: [], reasons: [] as string[] };
  const trace = () => ({ atoms: traceAtoms, warnings, timings });

  let atoms: AtomicClaim[];
  if (decomposition.status === "failed") return { ...base, status: "decomposition_failed", reasons: [decomposition.reason], trace: trace() };
  if (decomposition.status === "unsafe") {
    warnings.push(`decomposition unsafe: ${decomposition.violations.map((v) => v.code).join(", ")}`);
    if ((deps.onUnsafeDecomposition ?? "verify_whole_claim") === "stop") return { ...base, status: "decomposition_unsafe", reasons: ["decomposition could not preserve meaning"], trace: trace() };
    atoms = [decomposition.fallback];
  } else atoms = decomposition.atoms;

  if (!deps.stance) return { ...base, status: "stance_unavailable", reasons: ["no stance classifier configured (selection pending — ADR 0014)"], trace: trace() };

  const assessments: EvidenceAssessment[] = [];
  for (const atom of atoms) {
    const r = await timed("retrieval", () => deps.retrieve(atom, claim));
    if (!r.ok) return { ...base, status: "no_scope", reasons: [r.status], trace: trace() };
    const { accepted, rejected } = requireProvenance(r.units);
    if (rejected.length) warnings.push(`${atom.id}: ${rejected.length} evidence unit(s) rejected for missing provenance`);
    let units = accepted, rerank: "off" | "applied" | "failed" = "off";
    if (deps.rerank && units.length > 1) {
      try {
        const ids = new Set(units.map((u) => u.id));
        // A reranker may only reorder/trim what it was given (it cannot inject evidence).
        const out = await timed("reranking", () => deps.rerank!.rerank(atom, units));
        units = out.filter((u) => ids.has(u.id));
        rerank = "applied";
      } catch {
        rerank = "failed";
        warnings.push(`${atom.id}: reranker failed — retrieval order kept`);
      }
    }
    let got: EvidenceAssessment[], contractViolations: string[];
    try {
      ({ assessments: got, contractViolations } = await timed("stance", () => assessStances(deps.stance!, units.map((evidence) => ({ atom, evidence })))));
    } catch {
      // Stance inference failed outright: abstain for the whole claim rather than verdict on partial data.
      return { ...base, status: "stance_unavailable", reasons: ["stance classifier failed"], trace: trace(), assessments };
    }
    const degraded = got.filter((a) => a.meta?.degraded).length;
    if (degraded) warnings.push(`${atom.id}: ${degraded} of ${got.length} stance assessment(s) unavailable (provider outage)`);
    if (contractViolations.length) warnings.push(`${atom.id}: stance contract violations: ${contractViolations.length}`);
    assessments.push(...got);
    traceAtoms.push({ atomId: atom.id, evidenceRetrieved: r.units.length, assessed: got.length, retrieval: r.info, rerank, degraded, contractViolations: contractViolations.length });
  }

  // Any assessment lost to a provider outage means the evidence was not fully read: no verdict.
  if (assessments.some((a) => a.meta?.degraded)) {
    return { ...base, status: "stance_unavailable", reasons: ["stance provider unavailable for part of the evidence"], trace: trace(), assessments };
  }

  const t0 = now();
  const matrix = buildEvidenceMatrix(atoms.map((a) => a.id), assessments);
  const atomVerdicts = atoms.map((a, i) => deriveAtomVerdict(a, matrix[i], cfg));
  const verdict = deriveClaimVerdict(atomVerdicts);
  timings.aggregation = Math.round(now() - t0);
  return {
    ...base,
    status: decomposition.status === "unsafe" ? "decomposition_unsafe" : "verified",
    atomVerdicts,
    verdict,
    reasons: [...new Set(atomVerdicts.flatMap((a) => a.reasons))],
    trace: trace(),
    assessments,
  };
}
