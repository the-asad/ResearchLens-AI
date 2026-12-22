/** Claimcheck metrics — tiny hand-computed fixtures (Milestone 5A). */
import { describe, expect, it } from "vitest";
import {
  bootstrapCI, claimcheckReport, cohensKappa, crossPaperMetrics, expectedCalibrationError, groundingMetrics, matchesGold, opsMetrics,
  retrievalMetrics, stanceMetrics, verdictMetrics, type Prediction,
} from "@/lib/claims/metrics";
import { aggregateConjunction, type Claim, type Verdict } from "@/lib/claims/schema";

const ev = (paper: string, page: number, anchor: string, stance: "SUPPORTS" | "CONTRADICTS" | "QUALIFIES" | "NEUTRAL") =>
  ({ paper, pages: [page], evidence: [anchor], modality: "prose" as const, stance, independence: "primary" as const });
const claim = (id: string, verdict: Verdict, evidence: ReturnType<typeof ev>[] = [], extra: Partial<Claim> = {}): Claim => ({
  id, claim: `claim ${id} text`, origin: "human_authored", author: "t", parents: [], categories: ["supported"], scope: "corpus", verdict, reasons: [],
  atoms: [{ id: "a1", text: `claim ${id} text`, type: "factual", spans: [[0, 10]], verdict, reasons: [], evidence }],
  label: { method: "read_from_source", labeller: "t", status: "provisional" }, ...extra,
});
const map = (ps: Prediction[]) => new Map(ps.map((p) => [p.id, p]));

describe("verdict metrics", () => {
  const gold = [claim("A", "SUPPORTED"), claim("B", "CONTRADICTED"), claim("C", "INSUFFICIENT_EVIDENCE"), claim("D", "PARTIALLY_SUPPORTED")];
  it("false-support rate counts SUPPORTED predictions over every non-SUPPORTED gold claim", () => {
    const m = verdictMetrics(gold, map([{ id: "A", verdict: "SUPPORTED" }, { id: "B", verdict: "SUPPORTED" }, { id: "C", verdict: "INSUFFICIENT_EVIDENCE" }, { id: "D", verdict: "SUPPORTED" }]));
    expect(m.falseSupportRate).toBeCloseTo(2 / 3);
    expect(m.falseSupportOnContradicted).toBe(1);
    expect(m.falseSupportOnInsufficient).toBe(0);
    expect(m.falseSupportIds).toEqual(["B", "D"]);
    expect(m.accuracy).toBe(0.5);
  });
  it("missing predictions count as INSUFFICIENT_EVIDENCE and are reported", () => {
    const m = verdictMetrics(gold, map([{ id: "A", verdict: "SUPPORTED" }]));
    expect(m.missing).toEqual(["B", "C", "D"]);
    expect(m.accuracy).toBe(0.5); // A and C correct
    expect(m.falseSupportRate).toBe(0);
  });
  it("macro-F1 averages only the classes present in gold; false-contradiction rate is symmetric", () => {
    const m = verdictMetrics(gold, map(gold.map((c) => ({ id: c.id, verdict: "CONTRADICTED" as Verdict }))));
    expect(m.falseContradictionRate).toBe(1);
    expect(m.perClass.CONTRADICTED).toMatchObject({ precision: 0.25, recall: 1 });
    expect(m.macroF1).toBeCloseTo(0.4 / 4); // F1(CONTRADICTED)=0.4, others 0
  });
});

describe("conjunction rule (gold compound labels)", () => {
  it("never yields SUPPORTED unless every atom is SUPPORTED", () => {
    expect(aggregateConjunction(["SUPPORTED", "CONTRADICTED"])).toBe("CONTRADICTED");
    expect(aggregateConjunction(["SUPPORTED", "INSUFFICIENT_EVIDENCE"])).toBe("PARTIALLY_SUPPORTED");
    expect(aggregateConjunction(["SUPPORTED", "MIXED_EVIDENCE"])).toBe("MIXED_EVIDENCE");
    expect(aggregateConjunction(["SUPPORTED", "SUPPORTED"])).toBe("SUPPORTED");
    expect(aggregateConjunction(["INSUFFICIENT_EVIDENCE", "NOT_VERIFIABLE"])).toBe("INSUFFICIENT_EVIDENCE");
  });
});

describe("evidence alignment, stance and retrieval", () => {
  const g = claim("A", "MIXED_EVIDENCE", [ev("bert", 8, "hurts performance", "SUPPORTS"), ev("roberta", 5, "removing the nsp loss", "CONTRADICTS"), ev("t5", 2, "distractor", "NEUTRAL")], { consensus: "CONTEXT_DEPENDENT" });
  it("a predicted unit matches gold only with the same paper, a gold page and the anchor text", () => {
    expect(matchesGold({ paper: "bert", page: 8, text: "Removing NSP hurts performance on QNLI" }, g.atoms[0].evidence[0])).toBe(true);
    expect(matchesGold({ paper: "bert", page: 9, text: "hurts performance" }, g.atoms[0].evidence[0])).toBe(false);
    expect(matchesGold({ paper: "roberta", page: 8, text: "hurts performance" }, g.atoms[0].evidence[0])).toBe(false);
  });
  const pred: Prediction = {
    id: "A", verdict: "MIXED_EVIDENCE", consensus: "CONTEXT_DEPENDENT",
    evidence: [
      { id: "E1", paper: "xlnet", page: 1, text: "irrelevant", rank: 1, stance: "NEUTRAL" },
      { id: "E2", paper: "roberta", page: 5, text: "Removing the NSP loss matches", rank: 2, stance: "SUPPORTS" },
      { id: "E3", paper: "bert", page: 8, text: "it hurts performance significantly", rank: 3, stance: "SUPPORTS" },
    ],
  };
  it("stance is scored on gold evidence; unfound gold evidence counts as NEUTRAL; contradiction recall is reported", () => {
    const m = stanceMetrics([g], map([pred]));
    expect(m.n).toBe(3);
    expect(m.matched).toBe(2);
    expect(m.contradictionRecall).toBe(0); // the roberta contradiction was labelled SUPPORTS
    expect(m.perClass.SUPPORTS.recall).toBe(1);
  });
  it("retrieval uses only bearing gold evidence and reports paper coverage", () => {
    const m = retrievalMetrics([g], map([pred]));
    expect(m.recallAt[1]).toBe(0);
    expect(m.recallAt[3]).toBe(1);
    expect(m.mrr).toBe(0.5);
    expect(m.paperCoverageAt10).toBe(1);
  });
  it("disagreement is preserved only with a non-consensus verdict AND both sides cited", () => {
    expect(crossPaperMetrics([g], map([pred])).disagreementPreserved).toBe(0); // no CONTRADICTS/QUALIFIES unit
    const fixed = { ...pred, evidence: pred.evidence!.map((u) => (u.id === "E2" ? { ...u, stance: "CONTRADICTS" as const } : u)) };
    expect(crossPaperMetrics([g], map([fixed])).disagreementPreserved).toBe(1);
    expect(crossPaperMetrics([g], map([{ ...fixed, verdict: "SUPPORTED" }])).collapsedToConsensus).toBe(1);
  });
});

describe("grounding", () => {
  const g = claim("A", "SUPPORTED", [ev("transformer", 1, "28.4 bleu", "SUPPORTS")]);
  it("citation precision/recall, unsupported sentences and numeric fidelity", () => {
    const p: Prediction = {
      id: "A", verdict: "SUPPORTED",
      evidence: [{ id: "E1", paper: "transformer", page: 1, text: "achieves 28.4 BLEU on WMT 2014" }, { id: "E2", paper: "bert", page: 3, text: "340M parameters" }],
      sentences: [
        { text: "The model reaches 28.4 BLEU.", evidenceIds: ["E1"] },
        { text: "It has 340M parameters.", evidenceIds: ["E2"] },
        { text: "It is the best model of 2017.", evidenceIds: [] },
        { text: "It reaches 41.8 BLEU.", evidenceIds: ["E1"] },
      ],
    };
    const m = groundingMetrics([g], map([p]));
    expect(m.citationPrecision).toBe(0.5);
    expect(m.citationRecall).toBe(1);
    expect(m.unsupportedSentenceRate).toBe(0.25);
    expect(m.numbers).toBe(4); // 28.4, 340, 2017, 41.8
    expect(m.numericFidelity).toBe(0.5); // 28.4 and 340 are in cited text; 2017 is uncited; 41.8 is not in E1
  });
});

describe("calibration, operations, uncertainty", () => {
  it("ECE is zero for perfectly calibrated confidences and positive otherwise", () => {
    const gold = [claim("A", "SUPPORTED"), claim("B", "SUPPORTED")];
    expect(expectedCalibrationError(gold, map([{ id: "A", verdict: "SUPPORTED", confidence: 1 }, { id: "B", verdict: "SUPPORTED", confidence: 1 }])).ece).toBe(0);
    expect(expectedCalibrationError(gold, map([{ id: "A", verdict: "CONTRADICTED", confidence: 0.9 }, { id: "B", verdict: "SUPPORTED", confidence: 0.9 }])).ece).toBeCloseTo(0.4);
    expect(expectedCalibrationError(gold, map([{ id: "A", verdict: "SUPPORTED" }])).ece).toBeNull();
  });
  it("operations: latency percentiles, call counts, cache-hit and fallback rates", () => {
    const m = opsMetrics([
      { id: "A", verdict: "SUPPORTED", ops: { latencyMs: 100, embeddingCalls: 1, generativeCalls: 2, cacheHits: 1, cacheRequests: 2, fallbackUsed: true } },
      { id: "B", verdict: "SUPPORTED", ops: { latencyMs: 300, embeddingCalls: 0, generativeCalls: 1, cacheHits: 1, cacheRequests: 1 } },
    ]);
    expect(m).toMatchObject({ latencyP50: 300, embeddingCallsMean: 0.5, generativeCallsTotal: 3, fallbackRate: 0.5 });
    expect(m.cacheHitRate).toBeCloseTo(2 / 3);
  });
  it("bootstrap intervals are deterministic for a seed and bracket the estimate", () => {
    const gold = Array.from({ length: 40 }, (_, i) => claim(`C${i}`, i % 4 ? "SUPPORTED" : "CONTRADICTED"));
    const stat = (s: Claim[]) => s.filter((c) => c.verdict === "SUPPORTED").length / s.length;
    const a = bootstrapCI(gold, stat, { seed: 3 }), b = bootstrapCI(gold, stat, { seed: 3 });
    expect(a).toEqual(b);
    expect(a.lo).toBeLessThanOrEqual(a.estimate);
    expect(a.hi).toBeGreaterThanOrEqual(a.estimate);
  });
  it("the report headline uses independent claims only", () => {
    const gold = [claim("A", "CONTRADICTED"), claim("S", "CONTRADICTED", [], { origin: "synthetic_perturbation", parents: ["A"], label: { method: "constructed", labeller: "t", status: "provisional" } })];
    const r = claimcheckReport(gold, [{ id: "A", verdict: "CONTRADICTED" }, { id: "S", verdict: "SUPPORTED" }]);
    expect(r.headline.n).toBe(1);
    expect(r.headline.falseSupportRate.estimate).toBe(0);
    expect(r.verdict.synthetic.falseSupportRate).toBe(1);
  });
});

describe("inter-annotator agreement", () => {
  it("Cohen's kappa: 1 for identical labels, 0 for chance-level agreement", () => {
    expect(cohensKappa(["S", "C", "S", "I"], ["S", "C", "S", "I"]).kappa).toBe(1);
    expect(cohensKappa(["S", "S", "C", "C"], ["S", "C", "S", "C"]).kappa).toBeCloseTo(0);
    expect(() => cohensKappa([], [])).toThrow();
  });
});

describe("evidence-disjoint slice", () => {
  it("keeps only claims whose bearing evidence pages never appear in the other claims", async () => {
    const { evidenceDisjointIds } = await import("@/lib/claims/freeze");
    const a = claim("A", "SUPPORTED", [ev("bert", 8, "x", "SUPPORTS")]);
    const b = claim("B", "SUPPORTED", [ev("bert", 9, "y", "SUPPORTS"), ev("t5", 1, "z", "NEUTRAL")]);
    const c = claim("C", "INSUFFICIENT_EVIDENCE");
    const other = claim("O", "CONTRADICTED", [ev("bert", 8, "different sentence, same page", "CONTRADICTS"), ev("t5", 1, "z", "SUPPORTS")]);
    expect([...evidenceDisjointIds([a, b, c], [other])].sort()).toEqual(["B", "C"]); // NEUTRAL t5#1 in B does not count
    const r = claimcheckReport([a, b], [{ id: "A", verdict: "SUPPORTED" }, { id: "B", verdict: "SUPPORTED" }], { evidenceDisjointIds: new Set(["B"]) });
    expect(r.headlineEvidenceDisjoint?.n).toBe(1);
  });
});
