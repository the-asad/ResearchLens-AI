/** The worked examples on Research Chat and Verify Claim must agree with the product's own rules. */
import { describe, expect, it } from "vitest";
import { decompose, ruleBasedDecomposer } from "@/lib/claims/decomposition";
import { aggregateConjunction, type Verdict } from "@/lib/claims/schema";
import { normativePrecheck } from "@/lib/claims/product";
import type { OriginalClaim } from "@/lib/claims/model";
import { CLAIMS, MATRIX, STATES } from "@/components/app/lessons/content";
import { VERDICTS } from "@/components/app/lessons/parts";
import { VERDICT_LABEL } from "@/app/(app)/verify/verify-result";

const split = async (text: string) => {
  const r = await decompose({ text, projectId: "p", documentIds: [] } as unknown as OriginalClaim, ruleBasedDecomposer);
  return r.status === "ok" ? r.atoms.map((a) => a.proposition) : [r.status];
};
const partVerdict = { SUPPORTS: "SUPPORTED", CONTRADICTS: "CONTRADICTED", NO_POSITION: "INSUFFICIENT_EVIDENCE" } as const;

describe("illustrated claims", () => {
  it("splits into the parts the page shows", async () => {
    expect(await split(CLAIMS.compound)).toEqual(["The base Transformer uses 8 attention heads.", "The base Transformer was trained on 32 GPUs."]);
    expect(await split(CLAIMS.partial)).toHaveLength(2);
    for (const c of [CLAIMS.supported, CLAIMS.contradicted, CLAIMS.silent]) expect(await split(c)).toHaveLength(1);
  });

  it("ends in the verdict the rules give", () => {
    for (const s of STATES) {
      if (s.verdict === "NOT_VERIFIABLE") expect(normativePrecheck(s.claim)).not.toBeNull();
      else expect(normativePrecheck(s.claim)).toBeNull();
      if (!s.rows.length || s.verdict === "MIXED_EVIDENCE") continue;
      expect(aggregateConjunction(s.rows.map((r) => partVerdict[r.position] as Verdict)), s.verdict).toBe(s.verdict);
    }
    expect(STATES).toHaveLength(7);
    expect(aggregateConjunction(MATRIX.map((r) => partVerdict[r.position] as Verdict))).toBe("CONTRADICTED");
  });

  it("uses the same names as real results", () => {
    for (const [k, v] of Object.entries(VERDICTS)) expect(v.label).toBe(VERDICT_LABEL[k as keyof typeof VERDICT_LABEL]);
  });
});
