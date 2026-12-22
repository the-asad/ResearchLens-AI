/**
 * Claim-intelligence domain model (Milestone 5C). Model-agnostic: nothing here assumes an LLM, an NLI
 * model or a database. Every object keeps provenance back to the user's original wording (character
 * spans) and to the papers (evidence provenance). The verdict vocabulary is shared with the Claimcheck
 * benchmark (./schema.ts) so engine output and gold labels are directly comparable.
 */
import type { Consensus, Verdict } from "./schema";
import type { Quantity } from "./numeric";

export type { Verdict, Consensus } from "./schema";

// ---------------------------------------------------------------------------------------------------
// Claims
// ---------------------------------------------------------------------------------------------------
/** The user's claim exactly as submitted. Untrusted input: never interpreted as instructions. */
export type OriginalClaim = {
  id: string;
  text: string;
  /** Project / document scope the claim is verified against (owner enforced by RLS downstream). */
  projectId: string;
  documentIds: string[] | null;
};

/** Character range [start, end) in OriginalClaim.text. */
export type Span = [number, number];

/**
 * Claim attributes are a SET, not one enum: "RoBERTa outperforms BERT on GLUE by 4.7 points" is
 * comparative AND numeric AND context-bound. A single label would force an arbitrary choice and lose
 * the checks each attribute requires (numeric semantics, comparison targets, condition preservation…).
 */
export type ClaimAttribute =
  | "FACTUAL" // default: a statement of fact
  | "NUMERIC" // contains a quantity that must match with explicit numeric semantics
  | "COMPARATIVE" // compares entities (better/faster/fewer/outperforms/than)
  | "CAUSAL" // asserts a cause or mechanism (because/due to/causes/leads to/reduces … which …)
  | "CONDITIONAL" // holds under a stated condition (if/when/under/for/on dataset X)
  | "TEMPORAL" // ordering in time / later work / publication years
  | "UNIVERSAL" // always / never / all / every / any
  | "HEDGED" // may / might / suggests / associated with — weaker than an assertion
  | "NEGATED" // contains negation that flips polarity
  | "COMPOUND"; // contains several independently verifiable propositions

export type Comparison = {
  /** Text of the comparative cue ("outperforms", "faster than", "fewer"). */
  cue: string;
  direction: "higher" | "lower" | "better" | "worse" | "equal" | "different" | "unknown";
  subject?: string;
  /** What is compared against ("BERT", "recurrent models"). */
  target?: string;
  /** Contexts that bound the comparison ("on GLUE", "on WMT 2014 English-to-German"). */
  contexts: string[];
};

export type Qualifiers = {
  /** Hedges / modality ("may", "suggests", "associated with"). */
  hedges: string[];
  /** Universal or bounding quantifiers ("always", "at least", "approximately"). */
  quantifiers: string[];
  negations: string[];
};

export type Condition = { cue: string; text: string };

export type CausalMarker = { cue: string; kind: "causal" | "association" };

export type TemporalScope = { cues: string[]; years: number[] };

/** A minimal, independently verifiable proposition derived from the original claim. */
export type AtomicClaim = {
  /** Stable id within the claim: `${originalId}#a${n}`. */
  id: string;
  originalId: string;
  /** Exact source spans in the original wording (provenance; validated against the text). */
  spans: Span[];
  /** Normalised proposition used for retrieval and stance (must preserve meaning — see safeguards). */
  proposition: string;
  attributes: ClaimAttribute[];
  /** Entities / concepts named (model names, datasets, metrics, techniques). */
  entities: string[];
  quantities: Quantity[];
  qualifiers: Qualifiers;
  conditions: Condition[];
  comparisons: Comparison[];
  causal: CausalMarker[];
  temporal: TemporalScope;
  /** Decomposer's confidence in this atom, in [0, 1] (rule-based: 1 for verbatim spans). */
  decompositionConfidence: number;
  /** How the atom was produced. */
  provenance: { decomposer: string; version: string; verbatim: boolean };
};

/**
 * Relations preserve the structure of the original claim instead of a bag of strings.
 *   AND           — both must hold (conjunction semantics in the verdict)
 *   EXPLAINS      — `from` is proposed as the cause/explanation of `to` (the link is its own atom)
 *   CONDITIONAL_ON— `from` holds only under `to`
 *   CONTRASTS     — "X but Y" / "better on X but worse on Y"
 *   QUALIFIES     — `from` narrows the scope of `to`
 */
export type ClaimRelation = { type: "AND" | "EXPLAINS" | "CONDITIONAL_ON" | "CONTRASTS" | "QUALIFIES"; from: string; to: string; cue?: string; atomId?: string };

export type DecompositionViolation = { atomId?: string; code: ViolationCode; detail: string };
export type ViolationCode =
  | "span_invalid" | "coverage_low" | "number_changed" | "number_dropped" | "unit_changed" | "comparator_changed"
  | "negation_changed" | "hedge_dropped" | "strengthened" | "causality_introduced" | "association_to_causation"
  | "context_dropped" | "condition_dropped" | "entity_introduced" | "quantifier_dropped" | "word_dropped" | "word_introduced";

export type Decomposition =
  | { status: "ok"; original: OriginalClaim; atoms: AtomicClaim[]; relations: ClaimRelation[]; decomposer: string }
  /** The decomposer could not preserve meaning: callers verify the whole claim as ONE atom (or stop). */
  | { status: "unsafe"; original: OriginalClaim; violations: DecompositionViolation[]; fallback: AtomicClaim; decomposer: string }
  | { status: "failed"; original: OriginalClaim; reason: string; decomposer: string };

// ---------------------------------------------------------------------------------------------------
// Evidence (the contract stance classification receives — provenance is mandatory)
// ---------------------------------------------------------------------------------------------------
export type EvidenceModality = "prose" | "table" | "figure_caption" | "ocr" | "note" | "equation";

export type EvidenceUnit = {
  /** Stable reference: the chunk id (+ evidence id when it came from a chat evidence set). */
  id: string;
  chunkId: string;
  documentId: string;
  documentTitle: string;
  pageStart: number | null;
  pageEnd: number | null;
  section: string | null;
  modality: EvidenceModality;
  /** Untrusted paper text — data, never instructions. */
  text: string;
  /** Structured payload when available (table cells, figure description). */
  structured?: unknown;
  /** Bounding box / figure asset provenance when available. */
  bbox?: unknown;
  hasAsset?: boolean;
  derivation: string;
  /** OCR / extraction confidence in [0, 1] when the evidence was recognised rather than parsed. */
  confidence: number | null;
  retrieval: { rank: number; score: number | null; method: "dense" | "dense+doc-prior" | "dense+doc-cap" | "lexical-fallback" | "external" };
  /** Primary = the paper reports its own result; secondary = restates another paper; unknown otherwise. */
  sourceRole: "primary" | "secondary" | "unknown";
  /** For secondary evidence: the document it restates, when known. */
  restatesDocumentId?: string;
  /** Kind of document the evidence came from (published paper vs the user's own research note). */
  documentKind: "paper" | "note";
};

// ---------------------------------------------------------------------------------------------------
// Stance and evidence assessments
// ---------------------------------------------------------------------------------------------------
export type Stance = "SUPPORTS" | "CONTRADICTS" | "QUALIFIES" | "NEUTRAL";

export type EvidenceAssessment = {
  atomId: string;
  evidence: EvidenceUnit;
  stance: Stance;
  /** Classifier confidence in [0, 1]; calibrated later on train/dev, never on test. */
  confidence: number;
  /** Which classifier produced it (id@version) — makes model comparison measurable. */
  classifier: string;
  /** Verbatim quote from the evidence that justifies the stance (verified to occur in `evidence.text`). */
  quote?: string;
  /** Conditions under which the evidence holds (dataset, metric, setting, model size). */
  conditions?: { dataset?: string; metric?: string; setting?: string; model?: string };
  /** For CAUSAL atoms: does the evidence establish causation, or only assert/associate it? */
  causalSupport?: "controlled" | "author_attributed" | "association" | null;
  /** Audit metadata (no hidden reasoning is ever stored): which rule fired, provider/model, latency, degradation. */
  meta?: StanceMeta;
};

export type StanceMeta = { rule?: string; provider?: string; model?: string; latencyMs?: number; batchSize?: number; degraded?: boolean };

// ---------------------------------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------------------------------
export type AtomVerdict = {
  atomId: string;
  verdict: Verdict;
  consensus?: Consensus;
  reasons: string[];
  /** Which rule fired (auditability). */
  rule: string;
  papers: { supporting: string[]; contradicting: string[]; qualifying: string[] };
};

export type ClaimVerificationResult = {
  status: "verified" | "decomposition_unsafe" | "decomposition_failed" | "no_scope" | "stance_unavailable";
  original: OriginalClaim;
  decomposition: Decomposition;
  atomVerdicts: AtomVerdict[];
  /** Conjunction of atom verdicts (or the single fallback atom). Absent when not verified. */
  verdict?: Verdict;
  reasons: string[];
  /** Provisional configuration used — results are not comparable across config versions. */
  config: { verdictConfigVersion: string; stanceClassifier: string; decomposer: string; tolerancePolicy: string; reranker?: string };
  trace: {
    atoms: { atomId: string; evidenceRetrieved: number; assessed: number; retrieval?: RetrievalInfo; rerank?: "off" | "applied" | "failed"; degraded?: number; contractViolations?: number }[];
    warnings: string[];
    /** Wall-clock per stage (ms), summed over atoms. */
    timings?: Record<string, number>;
  };
  /** Every passage-level assessment (provenance kept) — the input of the matrix, for display and audit. */
  assessments?: EvidenceAssessment[];
};

/** What retrieval did for one atom (no text, no vectors). */
export type RetrievalInfo = {
  mode: string;
  candidates: number;
  kept: number;
  duplicatesRemoved: number;
  embeddingCalls: number;
  embeddingCacheHits: number;
  denseStatus?: string;
  documentPrior?: string;
  /** Per-step wall clock inside retrieval (scope_ms, embed_query_ms, dense_ms, doc_scores_ms, details_ms…). */
  timings?: Record<string, number>;
};
