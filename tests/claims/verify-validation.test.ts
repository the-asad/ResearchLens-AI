/**
 * Verify Claim (Milestone 5E) — remaining validation with FAKE providers and deterministic fixtures.
 * No network, no API quota. Complements tests/claims/verify-claim.test.ts.
 *   1. provider routing for the stance call (Groq first → Gemini fallback → UNAVAILABLE);
 *   2. multi-atom claims through the real rule-based decomposer;
 *   3. multi-paper aggregation (one paper = one position).
 */
import { describe, expect, it, vi } from "vitest";
import { routeStructured } from "@/lib/ai/structured";
import { createHealthRegistry } from "@/lib/ai/health";
import { AiProviderError } from "@/lib/ai/errors";
import type { ProviderTarget } from "@/lib/ai/router";
import { stanceCompletion, STANCE_PARSER } from "@/lib/verify/stance-completion";
import { verifyClaim, type EvidenceRetriever } from "@/lib/claims/verify";
import { ruleBasedDecomposer } from "@/lib/claims/decomposition";
import { llmClassifier } from "@/lib/claims/stance-classifiers";
import { buildView } from "@/lib/claims/product";
import type { StanceClassifier } from "@/lib/claims/stance";
import type { EvidenceUnit, Stance } from "@/lib/claims/model";

const P = "11111111-1111-4111-8111-111111111111";
const DOCS = { A: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", B: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", C: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" } as const;
const TITLE = { A: "Paper A", B: "Paper B", C: "Paper C" } as const;
let n = 0;
const unit = (text: string, paper: keyof typeof DOCS = "A", over: Partial<EvidenceUnit> = {}): Partial<EvidenceUnit> => ({
  id: `u${++n}`, chunkId: `u${n}`, documentId: DOCS[paper], documentTitle: TITLE[paper], pageStart: 3, pageEnd: 3, section: "Results", modality: "prose",
  text, derivation: "pdf_text", confidence: null, retrieval: { rank: n, score: 0.8, method: "dense" }, sourceRole: "unknown", documentKind: "paper", ...over,
});
const claim = (text: string) => ({ id: "c", text, projectId: P, documentIds: null });

// ---------------------------------------------------------------------------------------------------
// 1. Provider routing for the stance call (fake providers through the real router + adapter)
// ---------------------------------------------------------------------------------------------------
/** A fake provider answering every pair of the batch with `stance`, quoting the passage verbatim. */
function provider(name: "groq" | "gemini", model: string, behaviour: "ok" | "down" | "malformed" | "overloaded", stance: Stance = "SUPPORTS"): ProviderTarget & { call: ReturnType<typeof vi.fn> } {
  const call = vi.fn(async (c: { input: string }) => {
    if (behaviour === "down") throw new AiProviderError("network", "transient", name, 500);
    if (behaviour === "overloaded") throw new AiProviderError("HTTP 503", "transient", name, 503);
    if (behaviour === "malformed") return { text: "{\"results\": \"not an array\"", model };
    const pairs = [...c.input.matchAll(/<pair id="(P\d+)">[\s\S]*?<passage[^>]*>([\s\S]*?)<\/passage>/g)];
    return { text: JSON.stringify({ results: pairs.map(([, id, passage]) => ({ id, stance, confidence: 0.9, quote: stance === "NEUTRAL" ? "" : passage.trim().split(/\s+/).slice(0, 5).join(" ") })) }), model };
  });
  return { provider: name, model, retries: 0, timeoutMs: 5_000, call };
}
function stanceVia(targets: ProviderTarget[]): StanceClassifier {
  const health = createHealthRegistry(() => Date.now());
  return llmClassifier(stanceCompletion((req) => routeStructured(targets, { ...req, system: "s" }, { health, deadlineMs: 20_000 })), { batchSize: 8, id: "llm-groq-first" });
}
const supportsRetriever: EvidenceRetriever = async () => ({ ok: true, units: [unit("Model Z uses eight attention heads in every layer.")] });

describe("stance provider routing (fake providers, real router)", () => {
  it("Groq answers first when healthy (the measured configuration); Gemini is never called", async () => {
    const groq = provider("groq", "gpt-oss-20b", "ok"), gemini = provider("gemini", "gemini-x", "ok");
    const v = buildView(await verifyClaim({ decomposer: ruleBasedDecomposer, retrieve: supportsRetriever, stance: stanceVia([gemini, groq]) }, claim("Model Z uses eight attention heads.")));
    expect(v.verdict).toBe("SUPPORTED");
    expect(groq.call).toHaveBeenCalledTimes(1);
    expect(gemini.call).not.toHaveBeenCalled();
    expect(v.why.providers).toEqual(["groq/gpt-oss-20b"]);
    expect(v.why.fallbackAssessments).toBe(0);
  });
  it("Groq unavailable → Gemini fallback answers; the label is kept and marked as a fallback-model label", async () => {
    const groq = provider("groq", "gpt-oss-20b", "overloaded"), gemini = provider("gemini", "gemini-x", "ok");
    const v = buildView(await verifyClaim({ decomposer: ruleBasedDecomposer, retrieve: supportsRetriever, stance: stanceVia([gemini, groq]) }, claim("Model Z uses eight attention heads.")));
    expect(groq.call).toHaveBeenCalledTimes(1);
    expect(gemini.call).toHaveBeenCalledTimes(1);
    expect(v.verdict).toBe("SUPPORTED");
    expect(v.why.providers).toEqual(["gemini/gemini-x"]);
    expect(v.why.fallbackAssessments).toBe(1);
  });
  it("Groq malformed structured output → rejected inside the call → Gemini fallback (never parsed as a verdict)", async () => {
    const groq = provider("groq", "gpt-oss-20b", "malformed"), gemini = provider("gemini", "gemini-x", "ok", "CONTRADICTS");
    const v = buildView(await verifyClaim({ decomposer: ruleBasedDecomposer, retrieve: supportsRetriever, stance: stanceVia([groq, gemini]) }, claim("Model Z uses eight attention heads.")));
    expect(gemini.call).toHaveBeenCalledTimes(1);
    expect(v.verdict).toBe("CONTRADICTED");
  });
  it("Groq AND Gemini unavailable → UNAVAILABLE (never SUPPORTED, no matrix, no citations)", async () => {
    const v = buildView(await verifyClaim({ decomposer: ruleBasedDecomposer, retrieve: supportsRetriever, stance: stanceVia([provider("groq", "g", "down"), provider("gemini", "m1", "down"), provider("gemini", "m2", "overloaded")]) }, claim("Model Z uses eight attention heads.")));
    expect(v.verdict).toBe("UNAVAILABLE");
    expect(v.matrix).toEqual([]);
    expect(v.explanation.flatMap((e) => e.refs)).toEqual([]);
  });
  it("all providers malformed → passages rejected → INSUFFICIENT_EVIDENCE at worst, never SUPPORTED", async () => {
    const v = buildView(await verifyClaim({ decomposer: ruleBasedDecomposer, retrieve: supportsRetriever, stance: stanceVia([provider("groq", "g", "malformed"), provider("gemini", "m", "malformed")]) }, claim("Model Z uses eight attention heads.")));
    expect(["UNAVAILABLE", "INSUFFICIENT_EVIDENCE"]).toContain(v.verdict);
  });
  it("the adapter's parser is a shape check only (labels and quotes are enforced downstream)", () => {
    expect(STANCE_PARSER.safeParse({ results: [{ id: "P1", stance: "WHATEVER", confidence: 9, quote: "" }] }).success).toBe(true);
    expect(STANCE_PARSER.safeParse({ results: "x" }).success).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------------
// 2. Multi-atom claims (real rule-based decomposer; fixture evidence per atom)
// ---------------------------------------------------------------------------------------------------
/** Fixture classifier: a passage bears on an atom only when it carries that atom's marker. */
const marker = (decisions: Record<string, Stance>): StanceClassifier => ({
  id: "fixture", version: "1", kind: "baseline", usesNetwork: false, usesGenerativeModel: false,
  classify: async (inputs) => inputs.map(({ atom, evidence }) => {
    const key = Object.keys(decisions).find((k) => atom.proposition.includes(k) && evidence.text.includes(k));
    const s = key ? decisions[key] : "NEUTRAL";
    return s === "NEUTRAL" ? { stance: s, confidence: 0.9 } : { stance: s, confidence: 0.9, quote: evidence.text.slice(0, 30) };
  }),
});
const perAtom = (byKey: Record<string, Partial<EvidenceUnit>[]>): EvidenceRetriever => async (atom) => ({
  ok: true, units: Object.entries(byKey).flatMap(([k, units]) => (atom.proposition.includes(k) ? units : [])),
});
const CLAIM = "The base model uses 8 attention heads and was trained for 100,000 steps.";

describe("multi-atom claims", () => {
  it("decomposition: shared subject re-attached, spans recorded, both atoms verbatim-safe", async () => {
    const r = await verifyClaim({ decomposer: ruleBasedDecomposer, retrieve: perAtom({}), stance: marker({}) }, claim(CLAIM));
    expect(r.decomposition.status).toBe("ok");
    const atoms = r.decomposition.status === "ok" ? r.decomposition.atoms : [];
    expect(atoms.map((a) => a.proposition)).toEqual(["The base model uses 8 attention heads.", "The base model was trained for 100,000 steps."]);
    expect(atoms.every((a) => a.spans.length > 0)).toBe(true);
  });
  it("A both atoms supported → SUPPORTED, per-atom verdicts and evidence", async () => {
    const v = buildView(await verifyClaim({ decomposer: ruleBasedDecomposer, retrieve: perAtom({ heads: [unit("8 attention heads (h = 8)", "A", { section: "3.2.2 Multi-Head Attention", pageStart: 5, pageEnd: 5 })], steps: [unit("trained for 100,000 steps", "A", { section: "5.2 Hardware and Schedule", pageStart: 7, pageEnd: 7 })] }), stance: marker({ heads: "SUPPORTS", steps: "SUPPORTS" }) }, claim(CLAIM)));
    expect(v.verdict).toBe("SUPPORTED");
    expect(v.atoms.map((a) => a.verdict)).toEqual(["SUPPORTED", "SUPPORTED"]);
    // D: atoms answered from different sections / pages, each cited
    const secs = v.papers[0].evidence.map((e) => `${e.section}@${e.pageStart}`).sort();
    expect(secs).toEqual(["3.2.2 Multi-Head Attention@5", "5.2 Hardware and Schedule@7"]);
    expect(v.explanation.every((e) => e.refs.length === 1)).toBe(true);
  });
  it("B one supported + one contradicted → CONTRADICTED (a compound with a false part is never supported)", async () => {
    const v = buildView(await verifyClaim({ decomposer: ruleBasedDecomposer, retrieve: perAtom({ heads: [unit("8 attention heads")], steps: [unit("trained for 300,000 steps")] }), stance: marker({ heads: "SUPPORTS", steps: "CONTRADICTS" }) }, claim(CLAIM)));
    expect(v.atoms.map((a) => a.verdict)).toEqual(["SUPPORTED", "CONTRADICTED"]);
    expect(v.verdict).toBe("CONTRADICTED");
  });
  it("C one supported + one insufficient → PARTIALLY_SUPPORTED (not SUPPORTED)", async () => {
    const v = buildView(await verifyClaim({ decomposer: ruleBasedDecomposer, retrieve: perAtom({ heads: [unit("8 attention heads")], steps: [unit("an unrelated passage about BLEU")] }), stance: marker({ heads: "SUPPORTS" }) }, claim(CLAIM)));
    expect(v.atoms.map((a) => a.verdict)).toEqual(["SUPPORTED", "INSUFFICIENT_EVIDENCE"]);
    expect(v.verdict).toBe("PARTIALLY_SUPPORTED");
  });
  it("E numeric + factual atoms: numeric atom flagged NUMERIC, factual atom not; both verified", async () => {
    const r = await verifyClaim({ decomposer: ruleBasedDecomposer, retrieve: perAtom({ parameters: [unit("65 million parameters")], dropout: [unit("residual dropout is applied")] }), stance: marker({ parameters: "SUPPORTS", dropout: "SUPPORTS" }) }, claim("The base model has 65 million parameters and uses residual dropout."));
    const atoms = r.decomposition.status === "ok" ? r.decomposition.atoms : [];
    expect(atoms.map((a) => a.attributes.includes("NUMERIC"))).toEqual([true, false]);
    expect(r.verdict).toBe("SUPPORTED");
  });
  it("two subjects joined by 'and' are NOT split by the rule decomposer — checked as one atom (conservative)", async () => {
    const r = await verifyClaim({ decomposer: ruleBasedDecomposer, retrieve: perAtom({}), stance: marker({}) }, claim("BERT uses a masked language model objective and RoBERTa removes the next sentence prediction loss."));
    expect(r.decomposition.status === "ok" && r.decomposition.atoms.length).toBe(1);
  });
});

// ---------------------------------------------------------------------------------------------------
// 3. Multi-paper aggregation — one paper = one position
// ---------------------------------------------------------------------------------------------------
const byText: StanceClassifier = {
  id: "fixture", version: "1", kind: "baseline", usesNetwork: false, usesGenerativeModel: false,
  classify: async (inputs) => inputs.map(({ evidence }) => {
    const s: Stance = evidence.text.startsWith("YES") ? "SUPPORTS" : evidence.text.startsWith("NO") ? "CONTRADICTS" : evidence.text.startsWith("ONLY") ? "QUALIFIES" : "NEUTRAL";
    return s === "NEUTRAL" ? { stance: s, confidence: 0.9 } : { stance: s, confidence: 0.9, quote: evidence.text.slice(0, 12) };
  }),
};
const multi = async (units: Partial<EvidenceUnit>[], stance: StanceClassifier = byText) =>
  buildView(await verifyClaim({ decomposer: ruleBasedDecomposer, retrieve: async () => ({ ok: true, units }), stance }, claim("Technique Q improves accuracy.")));

describe("multi-paper aggregation", () => {
  it("two papers support → SUPPORTED with consensus, both papers in the matrix", async () => {
    const v = await multi([unit("YES Q helps", "A"), unit("YES Q improves results", "B")]);
    expect(v.verdict).toBe("SUPPORTED");
    expect(v.matrix.map((m) => m.paper).sort()).toEqual(["Paper A", "Paper B"]);
  });
  it("support vs contradiction across papers → MIXED_EVIDENCE, both sides cited", async () => {
    const v = await multi([unit("YES Q helps", "A"), unit("NO Q hurts", "B")]);
    expect(v.verdict).toBe("MIXED_EVIDENCE");
    expect(v.explanation.map((e) => e.refs.length)).toEqual([1, 1]);
  });
  it("one paper insufficient does not dilute another paper's support", async () => {
    const v = await multi([unit("YES Q helps", "A"), unit("Q is mentioned in passing", "B")]);
    expect(v.verdict).toBe("SUPPORTED");
    expect(v.matrix.find((m) => m.paper === "Paper B")?.position).toBe("NO_POSITION");
  });
  it("a verbose paper (6 supporting passages) cannot out-vote one contradicting paper", async () => {
    const v = await multi([...Array.from({ length: 6 }, (_, i) => unit(`YES Q helps (${i})`, "A")), unit("NO Q hurts", "B")]);
    expect(v.verdict).toBe("MIXED_EVIDENCE");
    expect(v.matrix).toHaveLength(2); // one row per paper, not per passage
  });
  it("three papers: two support, one qualifies → PARTIALLY_SUPPORTED; papers ordered by position, not passage count", async () => {
    const v = await multi([unit("YES a", "A"), unit("YES b", "B"), unit("ONLY for small models", "C"), unit("YES c", "A"), unit("YES d", "A")]);
    expect(v.verdict).toBe("PARTIALLY_SUPPORTED");
    expect(v.papers.map((p) => p.title)).toEqual(["Paper A", "Paper B", "Paper C"]);
  });
  it("one paper's evidence unavailable (provider outage on part of the batch) → UNAVAILABLE, not a partial verdict", async () => {
    const partial: StanceClassifier = { ...byText, classify: async (inputs) => inputs.map(({ evidence }) => (evidence.documentId === DOCS.B ? { stance: "NEUTRAL" as const, confidence: 0, meta: { degraded: true } } : { stance: "SUPPORTS" as const, confidence: 0.9, quote: evidence.text.slice(0, 8) })) };
    const v = await multi([unit("YES Q helps", "A"), unit("NO Q hurts", "B")], partial);
    expect(v.verdict).toBe("UNAVAILABLE");
  });
  it("one paper missing provenance metadata is excluded (and reported); the others still decide", async () => {
    const v = await multi([unit("YES Q helps", "A"), unit("NO Q hurts", "B", { pageStart: null })]);
    expect(v.verdict).toBe("SUPPORTED");
    expect(v.why.warnings.join(" ")).toMatch(/missing provenance/);
  });
});
