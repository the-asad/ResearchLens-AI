import { describe, expect, it } from "vitest";
import { applyConsistency, isInconsistent } from "@/lib/claims/consistency";

const sup = { stance: "SUPPORTS" as const, confidence: 0.95 };
const T = { threshold: 0.7 };

describe("paired-consistency safeguard (experimental)", () => {
  it("never silently accepts a passage that supports both an atom and its negation", () => {
    for (const policy of ["inconsistent", "abstain", "downgrade", "request-more-evidence"] as const) {
      const o = applyConsistency(sup, { negatedStance: "SUPPORTS" }, policy, T);
      expect(o.consistency).toBe("INCONSISTENT");
      expect(o.reason).toMatch(/negation/);
      expect(o.decisive && o.confidence === sup.confidence).toBe(false);
    }
  });
  it("implements each policy deterministically", () => {
    const s = { contradictionOfAtom: 0.9 };
    expect(applyConsistency(sup, s, "inconsistent", T)).toMatchObject({ stance: "SUPPORTS", decisive: false, needsMoreEvidence: false });
    expect(applyConsistency(sup, s, "abstain", T)).toMatchObject({ stance: "NEUTRAL", confidence: 0, decisive: false });
    expect(applyConsistency(sup, s, "downgrade", { threshold: 0.7, downgradeFactor: 0.5 })).toMatchObject({ stance: "SUPPORTS", confidence: 0.475, decisive: true });
    expect(applyConsistency(sup, s, "request-more-evidence", T)).toMatchObject({ stance: "NEUTRAL", needsMoreEvidence: true });
    expect(applyConsistency(sup, s, "abstain", T)).toEqual(applyConsistency(sup, s, "abstain", T));
  });
  it("leaves consistent and non-SUPPORTS judgements unchanged, and marks unchecked ones", () => {
    expect(applyConsistency(sup, { negatedStance: "CONTRADICTS", contradictionOfAtom: 0.1, entailmentOfNegation: 0.2 }, "abstain", T)).toMatchObject({ stance: "SUPPORTS", consistency: "CONSISTENT", decisive: true });
    expect(isInconsistent("CONTRADICTS", { negatedStance: "SUPPORTS" }, 0.7)).toBeNull();
    expect(applyConsistency(sup, null, "abstain", T)).toMatchObject({ consistency: "UNCHECKED", stance: "SUPPORTS" });
  });
  it("uses the threshold only as a boundary (provisional value, not frozen)", () => {
    expect(isInconsistent("SUPPORTS", { entailmentOfNegation: 0.69 }, 0.7)).toBeNull();
    expect(isInconsistent("SUPPORTS", { entailmentOfNegation: 0.7 }, 0.7)).not.toBeNull();
  });
});
