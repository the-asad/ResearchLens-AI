/**
 * Paired-consistency safeguard (Milestone 5D, EXPERIMENTAL — not wired into verifyClaim).
 *
 * One passage must not SUPPORT both an atom and its logical negation. When a check finds that it does (or
 * an independent checker finds the passage contradicts the atom), the original SUPPORTS is never accepted
 * silently. Four candidate policies, compared in eval/results/m5/stance-nli-hybrid-train+dev.json:
 *   inconsistent           keep the raw label for audit, mark the assessment INCONSISTENT; non-decisive
 *   abstain                NEUTRAL, confidence 0 (the passage is treated as not establishing the atom)
 *   downgrade              keep the label, multiply confidence by `factor` (thresholds then decide)
 *   request-more-evidence  NEUTRAL plus a flag asking the caller to retrieve further evidence
 * No policy or threshold is final: labels are single-annotated and the detector is measured on train/dev only.
 * Measured (ADR 0015): local NLI is NOT reliable enough to be the checker — it flags correct supports and
 * missed the one known double-support case. A credible checker is the stance classifier itself applied to
 * the negated atom (extra LLM calls; not yet run).
 */
import type { Stance } from "./model";

export type ConsistencyPolicy = "inconsistent" | "abstain" | "downgrade" | "request-more-evidence";
export type ConsistencySignal = {
  /** Stance the same (or another) classifier gives to the NEGATED atom on the same passage. */
  negatedStance?: Stance;
  /** Independent checker: P(passage contradicts atom), P(passage entails negated atom). */
  contradictionOfAtom?: number;
  entailmentOfNegation?: number;
};
export type ConsistencyOutcome = {
  stance: Stance;
  confidence: number;
  consistency: "CONSISTENT" | "INCONSISTENT" | "UNCHECKED";
  decisive: boolean;
  needsMoreEvidence: boolean;
  reason?: string;
};

/** Is a SUPPORTS judgement contradicted by the paired check? `threshold` is PROVISIONAL. */
export function isInconsistent(stance: Stance, s: ConsistencySignal, threshold: number): string | null {
  if (stance !== "SUPPORTS") return null;
  if (s.negatedStance === "SUPPORTS") return "supports both the atom and its negation";
  if ((s.contradictionOfAtom ?? 0) >= threshold) return "checker finds the passage contradicts the atom";
  if ((s.entailmentOfNegation ?? 0) >= threshold) return "checker finds the passage entails the negated atom";
  return null;
}

export function applyConsistency(
  a: { stance: Stance; confidence: number },
  signal: ConsistencySignal | null,
  policy: ConsistencyPolicy,
  opts: { threshold: number; downgradeFactor?: number },
): ConsistencyOutcome {
  if (!signal) return { ...a, consistency: "UNCHECKED", decisive: a.stance !== "NEUTRAL", needsMoreEvidence: false };
  const reason = isInconsistent(a.stance, signal, opts.threshold);
  if (!reason) return { ...a, consistency: "CONSISTENT", decisive: a.stance !== "NEUTRAL", needsMoreEvidence: false };
  switch (policy) {
    case "inconsistent": return { ...a, consistency: "INCONSISTENT", decisive: false, needsMoreEvidence: false, reason };
    case "abstain": return { stance: "NEUTRAL", confidence: 0, consistency: "INCONSISTENT", decisive: false, needsMoreEvidence: false, reason };
    case "downgrade": return { stance: a.stance, confidence: a.confidence * (opts.downgradeFactor ?? 0.5), consistency: "INCONSISTENT", decisive: true, needsMoreEvidence: false, reason };
    case "request-more-evidence": return { stance: "NEUTRAL", confidence: 0, consistency: "INCONSISTENT", decisive: false, needsMoreEvidence: true, reason };
  }
}
