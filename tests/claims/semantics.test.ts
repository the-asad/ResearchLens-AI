/** Claim semantics (Milestone 5C): numeric parsing + tolerance policies, multi-label taxonomy. */
import { describe, expect, it } from "vitest";
import { compareQuantities, EXACT, parseQuantities, relativeTolerance, STATED_PRECISION } from "@/lib/claims/numeric";
import { analyzeClaim } from "@/lib/claims/taxonomy";

const q = (s: string) => parseQuantities(s);

describe("numeric semantics", () => {
  it("captures value, scale, unit, comparator, metric and dataset context", () => {
    expect(q("BERT has 340M parameters.")[0]).toMatchObject({ value: 340e6, unit: "params", comparator: "=" });
    expect(q("at least 90% accuracy")[0]).toMatchObject({ value: 90, isPercentage: true, comparator: ">=", metric: "accuracy" });
    expect(q("approximately 340M")[0].comparator).toBe("~");
    expect(q("exactly 340M")[0].comparator).toBe("=");
    expect(q("The Transformer achieves 28.4 BLEU on the WMT 2014 English-to-German translation task.")[0]).toMatchObject({ value: 28.4, unit: "BLEU", metric: "bleu", context: "WMT 2014 English-to-German" });
  });
  it("handles scientific notation, ranges, '+' lower bounds and thousands separators", () => {
    expect(q("training cost 3.3 · 10^18 FLOPs")[0]).toMatchObject({ value: 3.3e18, unit: "FLOPs" });
    expect(q("learning rate 1e-4")[0].value).toBeCloseTo(1e-4);
    expect(q("between 1 and 2 days")[0]).toMatchObject({ value: 1, upper: 2, unit: "days" });
    expect(q("10–15% of tokens")[0]).toMatchObject({ value: 10, upper: 15, isPercentage: true });
    expect(q("up to 1,800+ times faster")[0]).toMatchObject({ value: 1800, unit: "x" });
  });
  it("does not treat years, section numbers or identifiers as quantities", () => {
    expect(q("published in 2017")).toEqual([]);
    expect(q("Section 3.2.2 describes it")).toEqual([]);
    expect(q("trained on 8 P100 GPUs").map((x) => x.value)).toEqual([8]);
    expect(q("see Table 3 and Figure 2")).toEqual([]);
  });
  it("records stated precision (significant digits) for rounding-aware comparison", () => {
    expect(q("340M parameters")[0].precision.significant).toBe(2);
    expect(q("334M parameters")[0].precision.significant).toBe(3);
    expect(q("28.4 BLEU")[0].precision).toEqual({ decimals: 1, significant: 3 });
  });
  it("tolerance is an explicit policy; the P009 pair is judged per policy, not decided", () => {
    const claimed = q("BERT-large has 334M parameters.")[0];
    const reported = q("Total Parameters=340M")[0];
    expect(compareQuantities(claimed, reported)).toEqual({ "exact-v1": "mismatch", "stated-precision-v1": "mismatch", "relative-1pct-v1": "mismatch", "relative-2pct-v1": "match" });
  });
  it("comparators are respected: '>= 90%' is satisfied by 92% and not by 88%", () => {
    const claimed = q("at least 90% accuracy")[0];
    expect(EXACT.judge(claimed, q("92% accuracy")[0])).toBe("match");
    expect(EXACT.judge(claimed, q("88% accuracy")[0])).toBe("mismatch");
    expect(EXACT.judge(q("about 340M")[0], q("336M")[0])).toBe("mismatch");
    expect(relativeTolerance(2).judge(q("about 340M")[0], q("336M")[0])).toBe("match");
    expect(STATED_PRECISION.judge(q("340M")[0], q("336M")[0])).toBe("match"); // 336 → 340 at 2 significant digits
  });
  it("units glued to numbers and number words are parsed (found by the train/dev representability check)", () => {
    expect(q("trained on over 160GB of text")[0]).toMatchObject({ value: 160, unit: "GB", comparator: ">" });
    expect(q("DistilBERT halves the number of layers")[0]).toMatchObject({ value: 0.5, unit: "x" });
    expect(q("trained on eight GPUs")[0]).toMatchObject({ value: 8, unit: "GPUs" });
    expect(q("model v2 and P100")).toEqual([]);
  });
  it("percentages and absolute values are incomparable", () => {
    expect(EXACT.judge(q("40%")[0], q("40 layers")[0])).toBe("incomparable");
  });
});

describe("claim taxonomy (multi-label, deterministic)", () => {
  const attrs = (s: string) => analyzeClaim(s).attributes.sort();
  it("BERT has 340M parameters → NUMERIC fact", () => expect(attrs("BERT has 340M parameters.")).toEqual(["FACTUAL", "NUMERIC"]));
  it("RoBERTa outperforms BERT on GLUE → COMPARATIVE + CONDITIONAL with the target and context kept", () => {
    const a = analyzeClaim("RoBERTa outperforms BERT on GLUE.");
    expect(a.attributes).toEqual(expect.arrayContaining(["COMPARATIVE", "CONDITIONAL"]));
    expect(a.comparisons[0]).toMatchObject({ direction: "better", target: "BERT", contexts: ["GLUE"] });
  });
  it("Removing NSP improves downstream performance → CAUSAL (an intervention claim)", () => {
    expect(attrs("Removing NSP improves downstream performance.")).toContain("CAUSAL");
  });
  it("'… because …' → CAUSAL + COMPOUND", () => {
    expect(attrs("Transformers train faster because self-attention reduces sequential operations.")).toEqual(expect.arrayContaining(["CAUSAL", "COMPOUND", "COMPARATIVE"]));
  });
  it("better on X but worse on Y → two comparisons, each bound to its own dataset", () => {
    const a = analyzeClaim("Model A performs better than Model B on dataset X but worse on dataset Y.");
    expect(a.attributes).toEqual(expect.arrayContaining(["COMPARATIVE", "COMPOUND", "CONDITIONAL"]));
    expect(a.comparisons.map((c) => c.contexts)).toEqual([["dataset X"], ["dataset Y"]]);
  });
  it("only explicit causal cues are CAUSAL; plain effect verbs stay factual (M5C review decision)", () => {
    expect(attrs("Label smoothing lowered the BLEU score.")).not.toContain("CAUSAL");
    expect(attrs("ALBERT reduces its parameter count through parameter sharing.")).not.toContain("CAUSAL");
    expect(attrs("Removing label smoothing lowered the BLEU score.")).toContain("CAUSAL"); // intervention phrasing
    expect(attrs("The parameter count is lower because of parameter sharing.")).toContain("CAUSAL"); // explicit connective
  });
  it("'compared with' and 'less … than' are comparatives (found by the train/dev representability check)", () => {
    expect(attrs("Sharing all parameters improved accuracy compared with not sharing them.")).toContain("COMPARATIVE");
    expect(attrs("Transformers require less training time than recurrent models.")).toContain("COMPARATIVE");
    expect(attrs("RoBERTa outperforms BERT on GLUE.")).not.toContain("CAUSAL"); // comparison, not an effect claim
  });
  it("universal, hedged, negated and temporal cues are separate attributes", () => {
    expect(attrs("Increasing the number of heads always improves quality.")).toEqual(expect.arrayContaining(["UNIVERSAL", "CAUSAL"]));
    expect(attrs("Dropout may be associated with lower perplexity.")).toContain("HEDGED");
    expect(analyzeClaim("Dropout is associated with lower perplexity.").causal).toEqual([{ cue: "associated with", kind: "association" }]);
    expect(attrs("Removing NSP does not improve performance.")).toEqual(expect.arrayContaining(["NEGATED", "CAUSAL"]));
    expect(attrs("RoBERTa later reported the opposite.")).toContain("TEMPORAL");
  });
});
