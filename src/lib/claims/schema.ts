/**
 * Claimcheck benchmark schema (Milestone 5A). Framework-free; used by the benchmark tooling now and by
 * the claim-verification engine later. Every gold label carries provenance: who/what produced it, how,
 * and the source evidence (paper + page + anchor phrase) it rests on.
 *
 * Labelling rules (see docs/eval/claimcheck-protocol.md):
 *  - Atomic verdicts are decided from evidence stances; the claim verdict is the CONJUNCTION of its
 *    atoms (aggregateConjunction), so a compound claim with one false part is never "supported".
 *  - A universal/unconditional claim is CONTRADICTED when the evidence reports a counter-example or the
 *    opposite result; it is PARTIALLY_SUPPORTED when the evidence states it only under a narrower
 *    condition without reporting the opposite.
 *  - MIXED_EVIDENCE: independent papers disagree; `consensus` says whether conditions explain it.
 *  - NOT_VERIFIABLE is a pre-check outcome (opinion / normative / not a factual claim), not a verdict
 *    about evidence.
 */
import { z } from "zod";

export const VERDICTS = ["SUPPORTED", "CONTRADICTED", "PARTIALLY_SUPPORTED", "MIXED_EVIDENCE", "INSUFFICIENT_EVIDENCE", "NOT_VERIFIABLE"] as const;
export type Verdict = (typeof VERDICTS)[number];

export const CONSENSUS = ["CONSENSUS", "MIXED", "CONTRADICTORY", "CONTEXT_DEPENDENT", "INSUFFICIENT"] as const;
export type Consensus = (typeof CONSENSUS)[number];

export const STANCES = ["SUPPORTS", "CONTRADICTS", "QUALIFIES", "NEUTRAL"] as const;
export type Stance = (typeof STANCES)[number];

export const ATOM_TYPES = ["factual", "numeric", "comparative", "causal", "temporal", "universal", "definitional"] as const;

export const ORIGINS = ["human_authored", "paper_derived", "synthetic_perturbation", "synthetic_compound"] as const;
export type Origin = (typeof ORIGINS)[number];
/** Origins whose wording was NOT produced by a template from another benchmark claim. */
export const INDEPENDENT_ORIGINS: readonly Origin[] = ["human_authored", "paper_derived"];

export const CATEGORIES = [
  "supported", "contradicted", "partial", "mixed", "insufficient", "not_verifiable",
  "numeric", "comparative", "causal", "temporal", "table", "adversarial", "compound",
  "distractor", "multi_paper", "secondary_source", "conditional", "paraphrase",
] as const;

export const REASONS = [
  "scope_overstated", "condition_mismatch", "author_attributed_causality", "secondary_source_only",
  "numeric_mismatch", "numeric_context_mismatch", "entity_swap", "negation", "counter_example",
  "not_in_corpus", "opinion", "different_model_size", "different_dataset", "different_metric",
  "newer_work_revises", "terminology",
] as const;

export const MODALITIES = ["prose", "table", "figure_caption", "ocr", "note"] as const;

export const PERTURBATIONS = [
  "number_change", "distractor_number", "comparative_reversal", "quantifier_universal", "negation",
  "entity_swap", "metric_swap", "dataset_swap", "paraphrase", "attribution_swap",
] as const;

const Conditions = z.object({ dataset: z.string().optional(), metric: z.string().optional(), setting: z.string().optional(), model: z.string().optional() }).strict();

export const GoldEvidence = z.object({
  paper: z.string(),
  pages: z.array(z.number().int().positive()).min(1),
  /** Anchor phrases; at least one must occur (normalised) on one of the pages in the cached paper text. */
  evidence: z.array(z.string().min(3)).min(1),
  modality: z.enum(MODALITIES),
  stance: z.enum(STANCES),
  /** primary = the paper reports its own finding; secondary = it restates another paper's claim. */
  independence: z.enum(["primary", "secondary"]),
  /** For secondary evidence: the corpus paper whose claim is restated. */
  origin_paper: z.string().optional(),
  conditions: Conditions.optional(),
}).strict();
export type GoldEvidence = z.infer<typeof GoldEvidence>;

export const Atom = z.object({
  id: z.string().regex(/^a\d+$/),
  text: z.string().min(5),
  type: z.enum(ATOM_TYPES),
  /** Character span(s) of the original claim this atom derives from (traceability). */
  spans: z.array(z.tuple([z.number().int().nonnegative(), z.number().int().positive()])).min(1),
  verdict: z.enum(VERDICTS),
  reasons: z.array(z.enum(REASONS)).default([]),
  evidence: z.array(GoldEvidence),
}).strict();
export type Atom = z.infer<typeof Atom>;

export const LabelProvenance = z.object({
  /** read_from_source: labeller read the cited pages; constructed: label follows from the perturbation;
   *  source_asserted: the claim text is a corpus paper's own statement, verified against the cited source. */
  method: z.enum(["read_from_source", "constructed", "source_asserted"]),
  labeller: z.string(),
  status: z.enum(["provisional", "double_annotated", "adjudicated"]),
  notes: z.string().optional(),
}).strict();

export const Claim = z.object({
  id: z.string().regex(/^CC1-[HPSC]\d{3}$/),
  claim: z.string().min(10),
  origin: z.enum(ORIGINS),
  /** Who wrote the claim wording (not the label). */
  author: z.string(),
  /** For paper_derived: where the wording comes from. */
  source: z.object({ paper: z.string(), pages: z.array(z.number().int().positive()), evidence: z.array(z.string()).min(1) }).strict().optional(),
  /** For synthetic claims: the benchmark claim(s) they were derived from. */
  parents: z.array(z.string()).default([]),
  perturbation: z.enum(PERTURBATIONS).optional(),
  categories: z.array(z.enum(CATEGORIES)).min(1),
  /** Papers the verifier may search ("corpus" = the whole 13-paper workspace). */
  scope: z.union([z.literal("corpus"), z.array(z.string()).min(1)]),
  verdict: z.enum(VERDICTS),
  consensus: z.enum(CONSENSUS).optional(),
  reasons: z.array(z.enum(REASONS)).default([]),
  atoms: z.array(Atom).min(1),
  label: LabelProvenance,
}).strict();
export type Claim = z.infer<typeof Claim>;

export const Dataset = z.object({
  name: z.literal("claimcheck"),
  version: z.string(),
  corpus: z.string(),
  description: z.string(),
  claims: z.array(Claim).min(1),
}).strict();
export type Dataset = z.infer<typeof Dataset>;

/**
 * Gold aggregation rule for compound claims (conjunction semantics). Order of precedence:
 * any CONTRADICTED → CONTRADICTED; else any MIXED_EVIDENCE → MIXED_EVIDENCE; all SUPPORTED → SUPPORTED;
 * all INSUFFICIENT (or NOT_VERIFIABLE) → that verdict; otherwise (some support, some partial/insufficient)
 * → PARTIALLY_SUPPORTED. It never yields SUPPORTED unless every atom is SUPPORTED.
 */
export function aggregateConjunction(atoms: Verdict[]): Verdict {
  if (!atoms.length) return "INSUFFICIENT_EVIDENCE";
  if (atoms.includes("CONTRADICTED")) return "CONTRADICTED";
  if (atoms.includes("MIXED_EVIDENCE")) return "MIXED_EVIDENCE";
  if (atoms.every((v) => v === "SUPPORTED")) return "SUPPORTED";
  if (atoms.every((v) => v === "NOT_VERIFIABLE")) return "NOT_VERIFIABLE";
  if (atoms.every((v) => v === "INSUFFICIENT_EVIDENCE" || v === "NOT_VERIFIABLE")) return "INSUFFICIENT_EVIDENCE";
  return "PARTIALLY_SUPPORTED";
}

/** Structural checks beyond the Zod schema (no file access). Returns human-readable problems. */
export function checkClaim(c: Claim, known: Set<string>, corpusPapers: Set<string>): string[] {
  const p: string[] = [];
  const agg = aggregateConjunction(c.atoms.map((a) => a.verdict));
  if (agg !== c.verdict) p.push(`${c.id}: claim verdict ${c.verdict} ≠ conjunction of atoms (${agg})`);
  for (const a of c.atoms) {
    for (const [s, e] of a.spans) if (e > c.claim.length || s >= e) p.push(`${c.id}/${a.id}: span [${s},${e}] outside claim`);
    const stances = new Set(a.evidence.map((e) => e.stance));
    if (a.verdict === "SUPPORTED" && !stances.has("SUPPORTS")) p.push(`${c.id}/${a.id}: SUPPORTED without SUPPORTS evidence`);
    if (a.verdict === "CONTRADICTED" && !stances.has("CONTRADICTS")) p.push(`${c.id}/${a.id}: CONTRADICTED without CONTRADICTS evidence`);
    if (a.verdict === "MIXED_EVIDENCE" && !(stances.has("SUPPORTS") && stances.has("CONTRADICTS"))) p.push(`${c.id}/${a.id}: MIXED without both stances`);
    if (a.verdict === "MIXED_EVIDENCE" && new Set(a.evidence.filter((e) => e.stance !== "NEUTRAL").map((e) => e.paper)).size < 2) p.push(`${c.id}/${a.id}: MIXED needs ≥2 papers`);
    if (a.verdict === "PARTIALLY_SUPPORTED" && !(stances.has("SUPPORTS") || stances.has("QUALIFIES"))) p.push(`${c.id}/${a.id}: PARTIAL without SUPPORTS/QUALIFIES evidence`);
    if ((a.verdict === "INSUFFICIENT_EVIDENCE" || a.verdict === "NOT_VERIFIABLE") && (stances.has("SUPPORTS") || stances.has("CONTRADICTS")))
      p.push(`${c.id}/${a.id}: ${a.verdict} must not carry SUPPORTS/CONTRADICTS evidence`);
    for (const e of a.evidence) {
      if (!corpusPapers.has(e.paper)) p.push(`${c.id}/${a.id}: unknown paper ${e.paper}`);
      if (e.independence === "secondary" && !e.origin_paper) p.push(`${c.id}/${a.id}: secondary evidence needs origin_paper`);
      if (c.scope !== "corpus" && !c.scope.includes(e.paper)) p.push(`${c.id}/${a.id}: evidence paper ${e.paper} outside scope`);
    }
  }
  const synthetic = c.origin === "synthetic_perturbation" || c.origin === "synthetic_compound";
  if (synthetic && !c.parents.length) p.push(`${c.id}: synthetic claim needs parents`);
  if (synthetic && c.label.method === "read_from_source" && c.origin === "synthetic_perturbation" && !c.perturbation) p.push(`${c.id}: perturbation type missing`);
  if (!synthetic && c.parents.length) p.push(`${c.id}: only synthetic claims have parents`);
  for (const parent of c.parents) if (!known.has(parent)) p.push(`${c.id}: unknown parent ${parent}`);
  if (c.origin === "paper_derived" && !c.source) p.push(`${c.id}: paper_derived claim needs its source`);
  if (c.origin === "synthetic_compound" && c.atoms.length < 2) p.push(`${c.id}: compound needs ≥2 atoms`);
  const prefix = { human_authored: "H", paper_derived: "P", synthetic_perturbation: "S", synthetic_compound: "C" }[c.origin];
  if (c.id[4] !== prefix) p.push(`${c.id}: id prefix does not match origin ${c.origin}`);
  if (c.verdict === "MIXED_EVIDENCE" && !c.consensus) p.push(`${c.id}: MIXED_EVIDENCE needs a consensus label`);
  return p;
}
