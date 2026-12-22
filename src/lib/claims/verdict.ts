/**
 * Deterministic verdict engine — SKELETON (Milestone 5C).
 *
 * Consumes the structured evidence matrix (paper-level positions), never raw LLM prose. Every verdict
 * names the rule that produced it. All thresholds live in one explicit, versioned config that is
 * PROVISIONAL and UNTUNED: values are placeholders chosen a priori, to be set on Claimcheck train/dev
 * only after the second annotation — never on test.
 */
import { aggregateConjunction } from "./schema";
import type { AtomicClaim, AtomVerdict, Consensus, Verdict } from "./model";
import type { EvidenceMatrix, PaperPosition } from "./matrix";

export type VerdictConfig = {
  version: string;
  /** Minimum classifier confidence for a stance to count. */
  minStanceConfidence: number;
  /** OCR / recognised text below this confidence never counts as evidence. */
  minRecognitionConfidence: number;
  /** Secondary-only support (a paper restating another) cannot make an atom SUPPORTED. */
  secondaryCanSupport: boolean;
  /** The user's own notes never count as published support. */
  notesCanSupport: boolean;
  /** CAUSAL atoms need evidence that establishes causation (controlled comparison / ablation). */
  causalRequiresControlledEvidence: boolean;
};

export const PROVISIONAL_VERDICT_CONFIG: VerdictConfig = Object.freeze({
  version: "verdict-rules-v0 (PROVISIONAL, UNTUNED)",
  minStanceConfidence: 0.5,
  minRecognitionConfidence: 0.6,
  secondaryCanSupport: false,
  notesCanSupport: false,
  causalRequiresControlledEvidence: true,
});

/** A paper's credible stances for one atom under the config (one paper = one vote per stance). */
function credible(p: PaperPosition, cfg: VerdictConfig) {
  if (p.notesOnly && !cfg.notesCanSupport) return { supports: false, contradicts: false, qualifies: false, secondarySupport: false };
  if (p.minRecognitionConfidence !== null && p.minRecognitionConfidence < cfg.minRecognitionConfidence) return { supports: false, contradicts: false, qualifies: false, secondarySupport: false };
  const s = p.strongest.SUPPORTS >= cfg.minStanceConfidence;
  const x = p.strongest.CONTRADICTS >= cfg.minStanceConfidence;
  const q = p.strongest.QUALIFIES >= cfg.minStanceConfidence;
  const secondary = p.secondaryOnly && !cfg.secondaryCanSupport;
  return {
    supports: s && !secondary && !(s && x), // support and contradiction inside ONE paper = conditional
    contradicts: x && !(s && x),
    qualifies: q || (s && x),
    secondarySupport: s && secondary,
  };
}

const conditionKey = (c: { dataset?: string; metric?: string; setting?: string; model?: string }) => JSON.stringify([c.dataset ?? "", c.metric ?? "", c.setting ?? "", c.model ?? ""]);

export function deriveAtomVerdict(atom: AtomicClaim, row: EvidenceMatrix[number], cfg: VerdictConfig = PROVISIONAL_VERDICT_CONFIG): AtomVerdict {
  const papers = row.papers.map((p) => ({ p, c: credible(p, cfg) }));
  const sup = papers.filter((x) => x.c.supports).map((x) => x.p);
  const con = papers.filter((x) => x.c.contradicts).map((x) => x.p);
  const qual = papers.filter((x) => x.c.qualifies).map((x) => x.p);
  const secondary = papers.filter((x) => x.c.secondarySupport).map((x) => x.p);
  const ids = (ps: PaperPosition[]) => ps.map((p) => p.documentId);
  const base = { atomId: atom.id, papers: { supporting: ids(sup), contradicting: ids(con), qualifying: ids(qual) } };
  const out = (verdict: Verdict, rule: string, reasons: string[] = [], consensus?: Consensus): AtomVerdict => ({ ...base, verdict, rule, reasons, ...(consensus ? { consensus } : {}) });

  if (sup.length && con.length) {
    // Independent papers disagree. Context-dependent when the two sides report different conditions.
    const sKeys = new Set(sup.flatMap((p) => p.conditions.map(conditionKey)));
    const xKeys = new Set(con.flatMap((p) => p.conditions.map(conditionKey)));
    const differ = sKeys.size > 0 && xKeys.size > 0 && [...sKeys].every((k) => !xKeys.has(k));
    return out("MIXED_EVIDENCE", "R1 support and contradiction from different papers", differ ? ["condition_mismatch"] : [], differ ? "CONTEXT_DEPENDENT" : "CONTRADICTORY");
  }
  if (con.length) return out("CONTRADICTED", "R2 only contradicting papers", qual.length ? ["counter_example"] : []);
  if (sup.length && qual.length) return out("PARTIALLY_SUPPORTED", "R3 support with qualification", ["condition_mismatch"]);
  if (qual.length) return out("PARTIALLY_SUPPORTED", "R4 only qualified support", ["condition_mismatch"]);
  if (sup.length) {
    const causal = atom.attributes.includes("CAUSAL");
    const controlled = sup.some((p) => p.assessments.some((a) => a.stance === "SUPPORTS" && a.causalSupport === "controlled"));
    if (causal && cfg.causalRequiresControlledEvidence && !controlled) return out("PARTIALLY_SUPPORTED", "R5 causal claim without controlled evidence", ["author_attributed_causality"]);
    return out("SUPPORTED", "R6 only supporting papers", [], sup.length >= 2 ? "CONSENSUS" : undefined);
  }
  if (secondary.length) return out("PARTIALLY_SUPPORTED", "R7 support only from secondary sources", ["secondary_source_only"]);
  return out("INSUFFICIENT_EVIDENCE", "R8 no credible bearing evidence", []);
}

/** Claim verdict = conjunction of atom verdicts (shared gold rule: never SUPPORTED with a false part). */
export function deriveClaimVerdict(atomVerdicts: AtomVerdict[]): Verdict {
  return aggregateConjunction(atomVerdicts.map((a) => a.verdict));
}
