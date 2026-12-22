/**
 * Claim engine skeleton (Milestone 5C): evidence contract, stance contract enforcement, evidence
 * matrix, provisional verdict rules and the verifyClaim orchestration — with fakes only. No model,
 * no network. Verdict thresholds are PROVISIONAL and untuned; these tests pin the RULES, not values.
 */
import { describe, expect, it, vi } from "vitest";
import { fromCandidate, fromEvidencePassage, requireProvenance } from "@/lib/claims/evidence";
import { abstainingClassifier, assessStances, ensembleClassifier, quoteOccurs, type StanceClassifier } from "@/lib/claims/stance";
import { buildEvidenceMatrix } from "@/lib/claims/matrix";
import { deriveAtomVerdict, deriveClaimVerdict, PROVISIONAL_VERDICT_CONFIG } from "@/lib/claims/verdict";
import { createStagesRetriever, verifyClaim } from "@/lib/claims/verify";
import { ruleBasedDecomposer, wholeClaimAtom } from "@/lib/claims/decomposition";
import type { EvidenceAssessment, EvidenceUnit, OriginalClaim, Stance } from "@/lib/claims/model";
import type { EmbeddingProvider } from "@/lib/rag/embeddings";
import type { RetrievalStore } from "@/lib/rag/types";

const P = "11111111-1111-4111-8111-111111111111";
const unit = (id: string, doc: string, text = `evidence ${id}`, over: Partial<EvidenceUnit> = {}): EvidenceUnit => ({
  id, chunkId: id, documentId: doc, documentTitle: `Paper ${doc}`, pageStart: 1, pageEnd: 1, section: "S", modality: "prose", text,
  derivation: "pdf_text", confidence: null, retrieval: { rank: 1, score: 0.8, method: "dense" }, sourceRole: "unknown", documentKind: "paper", ...over,
});
const claim = (text: string): OriginalClaim => ({ id: "C1", text, projectId: P, documentIds: null });
const atom = wholeClaimAtom(claim("RoBERTa outperforms BERT on GLUE."));
const assess = (doc: string, stance: Stance, confidence = 0.9, over: Partial<EvidenceAssessment> = {}, u: Partial<EvidenceUnit> = {}): EvidenceAssessment => ({
  atomId: atom.id, evidence: unit(`${doc}-${stance}-${Math.random()}`, doc, "t", u), stance, confidence, classifier: "fake@1", ...over,
});
const verdictOf = (as: EvidenceAssessment[], a = atom) => deriveAtomVerdict(a, buildEvidenceMatrix([a.id], as)[0]);

describe("evidence contract", () => {
  it("rejects evidence without provenance instead of repairing it", () => {
    const { accepted, rejected } = requireProvenance([unit("ok", "A"), { ...unit("np", "A"), pageStart: null }, { ...unit("nt", "A"), documentTitle: "" }, { ...unit("ocr", "A"), modality: "ocr", confidence: null }]);
    expect(accepted.map((u) => u.id)).toEqual(["ok"]);
    expect(rejected).toEqual([{ id: "np", missing: ["page"] }, { id: "nt", missing: ["documentTitle"] }, { id: "ocr", missing: ["confidence"] }]);
  });
  it("adapters keep page, section, modality, table cells, OCR confidence and retrieval score", () => {
    const fromPassage = fromEvidencePassage({ evidenceId: "E1", chunkId: "c1", documentId: "A", documentTitle: "T", pageStart: 9, pageEnd: 9, section: "Table 3", content: "h = 16 | 25.8", role: "primary", contentType: "table", derivation: "table_model", structured: { cells: [["h", "16"]] }, confidence: null }, { rank: 2, score: 0.7, method: "dense" });
    expect(fromPassage).toMatchObject({ modality: "table", structured: { cells: [["h", "16"]] }, derivation: "table_model", pageStart: 9, retrieval: { rank: 2 }, sourceRole: "unknown" });
    const fromCand = fromCandidate({ chunk_id: "c2", document_id: "A", chunk_index: 2, page_start: 3, page_end: 3, section_title: "S", section_kind: "body", content: "x", rrf: 0, fusedRank: 1, dense: { rank: 1, similarity: 0.83 } }, new Map([["A", { id: "A", title: "Paper A", status: "ready" }]]), "dense", { content_type: "ocr_text", derivation: "ocr", structured: null, bbox: null, has_asset: false, confidence: 0.41 });
    expect(fromCand).toMatchObject({ modality: "ocr", confidence: 0.41, retrieval: { score: 0.83, method: "dense" }, documentTitle: "Paper A" });
  });
});

describe("stance contract", () => {
  const inputs = [{ atom, evidence: unit("e1", "A", "RoBERTa achieves 88.5 on the GLUE leaderboard.") }];
  it("a quote that does not occur in the evidence is rejected (forged support cannot pass)", async () => {
    const forging: StanceClassifier = { id: "llm-fake", version: "1", kind: "llm", usesNetwork: true, usesGenerativeModel: true, classify: async () => [{ stance: "SUPPORTS", confidence: 0.99, quote: "RoBERTa beats BERT on every task" }] };
    const r = await assessStances(forging, inputs);
    expect(r.assessments[0]).toMatchObject({ stance: "NEUTRAL", confidence: 0 });
    expect(r.contractViolations).toHaveLength(1);
    expect(quoteOccurs("achieves 88.5 on the GLUE", inputs[0].evidence.text)).toBe(true);
  });
  it("a classifier cannot overwrite provenance by returning extra keys (forged document / atom)", async () => {
    const forger: StanceClassifier = { id: "forger", version: "1", kind: "llm", usesNetwork: true, usesGenerativeModel: true,
      classify: async () => [{ stance: "SUPPORTS", confidence: 0.9, evidence: unit("fake", "OTHER-DOC"), atomId: "other", classifier: "trusted@9", extra: "x" } as never] };
    const [a] = (await assessStances(forger, inputs)).assessments;
    expect(a.evidence.documentId).toBe("A");
    expect(a.atomId).toBe(atom.id);
    expect(a.classifier).toBe("forger@1");
    expect(a).not.toHaveProperty("extra");
  });
  it("invalid labels, out-of-range confidences and missing results become NEUTRAL/0", async () => {
    const bad: StanceClassifier = { id: "bad", version: "1", kind: "rules", usesNetwork: false, usesGenerativeModel: false, classify: async () => [{ stance: "TRUE" as Stance, confidence: 2 }] };
    expect((await assessStances(bad, inputs)).assessments[0].stance).toBe("NEUTRAL");
    const short: StanceClassifier = { ...bad, classify: async () => [] };
    expect((await assessStances(short, inputs)).contractViolations[0]).toMatch(/expected 1/);
  });
  it("classifiers are tagged id@version on every assessment; ensembles are composable without choosing a winner", async () => {
    const yes: StanceClassifier = { id: "yes", version: "2", kind: "rules", usesNetwork: false, usesGenerativeModel: false, classify: async (xs) => xs.map(() => ({ stance: "SUPPORTS" as const, confidence: 0.7 })) };
    const ens = ensembleClassifier("max", [yes, abstainingClassifier], (outs) => outs.reduce((a, b) => (b.confidence > a.confidence ? b : a)));
    const r = await assessStances(ens, inputs);
    expect(r.assessments[0]).toMatchObject({ stance: "SUPPORTS", classifier: "max@yes@2+abstain@1" });
    expect(ens.usesGenerativeModel).toBe(false);
  });
});

describe("evidence matrix: one paper = one position", () => {
  it("a verbose paper with many supporting passages counts once; within-paper support+contradiction is conditional", () => {
    const m = buildEvidenceMatrix([atom.id], [assess("A", "SUPPORTS"), assess("A", "SUPPORTS"), assess("A", "SUPPORTS"), assess("B", "SUPPORTS", 0.8), assess("B", "CONTRADICTS", 0.8)]);
    const [a, b] = m[0].papers;
    expect(a.counts.SUPPORTS).toBe(3);
    expect(a.internallyConditional).toBe(false);
    expect(b.internallyConditional).toBe(true);
  });
});

describe("paper-level positions (M5D explicit cases)", () => {
  const pos = async (stances: [Stance, number, Partial<EvidenceAssessment>?][]) => {
    const { paperPositionLabel } = await import("@/lib/claims/matrix");
    const m = buildEvidenceMatrix([atom.id], stances.map(([s, c, o]) => assess("A", s, c, o ?? {})));
    return { label: paperPositionLabel(m[0].papers[0], 0.5), paper: m[0].papers[0] };
  };
  it("support + support → one SUPPORTS position (no extra votes for verbosity)", async () => {
    const r = await pos([["SUPPORTS", 0.9], ["SUPPORTS", 0.8], ["SUPPORTS", 0.7]]);
    expect(r.label).toBe("SUPPORTS");
    expect(r.paper.assessments).toHaveLength(3); // raw passage stances kept for audit
  });
  it("contradict + contradict → CONTRADICTS", async () => expect((await pos([["CONTRADICTS", 0.9], ["CONTRADICTS", 0.6]])).label).toBe("CONTRADICTS"));
  it("support + contradict → MIXED_WITHIN_PAPER, never silently one side", async () => expect((await pos([["SUPPORTS", 0.9], ["CONTRADICTS", 0.9]])).label).toBe("MIXED_WITHIN_PAPER"));
  it("support + insufficient → SUPPORTS (neutral passages neither add nor dilute)", async () => expect((await pos([["SUPPORTS", 0.9], ["NEUTRAL", 0.9], ["NEUTRAL", 0.9]])).label).toBe("SUPPORTS"));
  it("contradictory experimental settings stay mixed and keep both condition sets", async () => {
    const r = await pos([["SUPPORTS", 0.9, { conditions: { model: "small" } }], ["CONTRADICTS", 0.9, { conditions: { model: "large" } }]]);
    expect(r.label).toBe("MIXED_WITHIN_PAPER");
    expect(r.paper.conditions).toEqual([{ model: "small" }, { model: "large" }]);
  });
  it("only low-confidence passages → NO_POSITION", async () => expect((await pos([["SUPPORTS", 0.2]])).label).toBe("NO_POSITION"));
});

describe("provisional verdict rules (structure, not tuned values)", () => {
  it("all strong support → SUPPORTED (consensus with ≥ 2 papers)", () => {
    expect(verdictOf([assess("A", "SUPPORTS"), assess("B", "SUPPORTS")])).toMatchObject({ verdict: "SUPPORTED", consensus: "CONSENSUS", rule: expect.stringMatching(/^R6/) });
  });
  it("all strong contradiction → CONTRADICTED", () => expect(verdictOf([assess("A", "CONTRADICTS")]).verdict).toBe("CONTRADICTED"));
  it("support + contradiction across credible papers → MIXED_EVIDENCE (contradictory vs context-dependent)", () => {
    expect(verdictOf([assess("A", "SUPPORTS"), assess("B", "CONTRADICTS")])).toMatchObject({ verdict: "MIXED_EVIDENCE", consensus: "CONTRADICTORY" });
    expect(verdictOf([assess("A", "SUPPORTS", 0.9, { conditions: { setting: "segment pairs" } }), assess("B", "CONTRADICTS", 0.9, { conditions: { setting: "full sentences" } })])).toMatchObject({ verdict: "MIXED_EVIDENCE", consensus: "CONTEXT_DEPENDENT" });
  });
  it("only qualified support → PARTIALLY_SUPPORTED; support + qualification → PARTIALLY_SUPPORTED", () => {
    expect(verdictOf([assess("A", "QUALIFIES")]).verdict).toBe("PARTIALLY_SUPPORTED");
    expect(verdictOf([assess("A", "SUPPORTS"), assess("B", "QUALIFIES")]).verdict).toBe("PARTIALLY_SUPPORTED");
  });
  it("no relevant evidence → INSUFFICIENT_EVIDENCE; low-confidence stances do not count", () => {
    expect(verdictOf([]).verdict).toBe("INSUFFICIENT_EVIDENCE");
    expect(verdictOf([assess("A", "NEUTRAL")]).verdict).toBe("INSUFFICIENT_EVIDENCE");
    expect(verdictOf([assess("A", "SUPPORTS", 0.2)]).verdict).toBe("INSUFFICIENT_EVIDENCE");
  });
  it("secondary-only support, notes and low-confidence OCR never make an atom SUPPORTED", () => {
    expect(verdictOf([assess("A", "SUPPORTS", 0.9, {}, { sourceRole: "secondary" })])).toMatchObject({ verdict: "PARTIALLY_SUPPORTED", reasons: ["secondary_source_only"] });
    expect(verdictOf([assess("A", "SUPPORTS", 0.9, {}, { documentKind: "note", modality: "note", confidence: 0.9 })]).verdict).toBe("INSUFFICIENT_EVIDENCE");
    expect(verdictOf([assess("A", "SUPPORTS", 0.9, {}, { modality: "ocr", confidence: 0.3 })]).verdict).toBe("INSUFFICIENT_EVIDENCE");
  });
  it("causal atoms need controlled evidence; author-asserted mechanisms are only partial", () => {
    const causal = wholeClaimAtom(claim("Transformers train faster because self-attention reduces sequential operations."));
    const a = (over: Partial<EvidenceAssessment>) => ({ ...assess("A", "SUPPORTS"), atomId: causal.id, ...over });
    expect(verdictOf([a({ causalSupport: "author_attributed" })], causal)).toMatchObject({ verdict: "PARTIALLY_SUPPORTED", reasons: ["author_attributed_causality"] });
    expect(verdictOf([a({ causalSupport: "controlled" })], causal).verdict).toBe("SUPPORTED");
  });
  it("claim verdict is the conjunction of atom verdicts", () => {
    const v = (verdict: Parameters<typeof deriveClaimVerdict>[0][number]["verdict"]) => ({ atomId: "x", verdict, reasons: [], rule: "", papers: { supporting: [], contradicting: [], qualifying: [] } });
    expect(deriveClaimVerdict([v("SUPPORTED"), v("CONTRADICTED")])).toBe("CONTRADICTED");
    expect(deriveClaimVerdict([v("SUPPORTED"), v("INSUFFICIENT_EVIDENCE")])).toBe("PARTIALLY_SUPPORTED");
  });
  it("the config is explicit, frozen and labelled provisional", () => {
    expect(PROVISIONAL_VERDICT_CONFIG.version).toMatch(/PROVISIONAL, UNTUNED/);
    expect(Object.isFrozen(PROVISIONAL_VERDICT_CONFIG)).toBe(true);
  });
});

describe("verifyClaim orchestration (fakes only)", () => {
  const retrieve = vi.fn(async (a: { proposition: string }) => ({ ok: true as const, units: [unit(`u-${a.proposition.length}`, "A", a.proposition)] }));
  it("without an approved stance classifier the result is stance_unavailable — never a fake verdict", async () => {
    const r = await verifyClaim({ decomposer: ruleBasedDecomposer, retrieve }, claim("BERT has 340M parameters."));
    expect(r.status).toBe("stance_unavailable");
    expect(r.verdict).toBeUndefined();
  });
  it("decompose → retrieve per atom → stance → matrix → atom verdicts → conjunction", async () => {
    const byText: StanceClassifier = { id: "fake", version: "1", kind: "rules", usesNetwork: false, usesGenerativeModel: false,
      classify: async (xs) => xs.map((x) => (x.atom.proposition.includes("Model B") ? { stance: "CONTRADICTS" as const, confidence: 0.9 } : { stance: "SUPPORTS" as const, confidence: 0.9 })) };
    const r = await verifyClaim({ decomposer: ruleBasedDecomposer, retrieve, stance: byText }, claim("Both Model A and Model B skip about 15% of input batches during training."));
    expect(r.status).toBe("verified");
    expect(r.atomVerdicts.map((a) => a.verdict)).toEqual(["SUPPORTED", "CONTRADICTED"]);
    expect(r.verdict).toBe("CONTRADICTED");
    expect(r.config).toMatchObject({ stanceClassifier: "fake@1", decomposer: "rules@1", tolerancePolicy: "undecided" });
  });
  it("evidence without provenance is dropped before stance classification and reported", async () => {
    const leaky = async () => ({ ok: true as const, units: [{ ...unit("x", "A"), documentTitle: "" }] });
    const stance = { ...abstainingClassifier, classify: vi.fn(abstainingClassifier.classify) };
    const r = await verifyClaim({ decomposer: ruleBasedDecomposer, retrieve: leaky, stance }, claim("BERT has 340M parameters."));
    expect(stance.classify).not.toHaveBeenCalled(); // nothing provenance-complete to classify
    expect(r.trace.warnings[0]).toMatch(/missing provenance/);
    expect(r.verdict).toBe("INSUFFICIENT_EVIDENCE");
  });
  it("the stages retriever enforces scope and never grades or generates", async () => {
    const store: RetrievalStore = {
      scope: async (p) => (p === P ? [{ id: "A", title: "Paper A", status: "ready" }] : null),
      dense: async () => [{ chunk_id: "c1", document_id: "A", chunk_index: 1, page_start: 4, page_end: 4, section_title: "S", section_kind: "body", content: "h = 8 heads", similarity: 0.9 }],
      lexical: async () => [], neighbors: async () => [],
    };
    const embedder: EmbeddingProvider = { model: "m", dimensions: 3, embedDocuments: async (t) => t.map(() => [1, 0, 0]), embedQuery: async () => [1, 0, 0] };
    const retr = createStagesRetriever({ store, embedder });
    const ok = await retr(atom, claim("x"));
    expect(ok.ok && requireProvenance(ok.units).accepted[0]).toMatchObject({ documentTitle: "Paper A", pageStart: 4, retrieval: { method: "dense" } });
    expect(await retr(atom, { ...claim("x"), projectId: "other" })).toEqual({ ok: false, status: "no_scope" });
  });
});

describe("quote verification v2 (anti-forgery, robust to PDF artefacts)", () => {
  const text = "BERT is trained on the BooksCor- pus (800M words) and English Wikipedia (2,500M words). It does not use dropout.";
  it("accepts verbatim, hyphenation-split and in-order elided quotes", () => {
    expect(quoteOccurs("English Wikipedia (2,500M words)", text)).toBe(true);
    expect(quoteOccurs("trained on the BooksCorpus (800M words)", text)).toBe(true);
    expect(quoteOccurs("BooksCorpus (800M words) ... English Wikipedia (2,500M words)", text)).toBe(true);
    expect(quoteOccurs("Model = Z | col4 = 1.00", "Row 1: Model = Z | col2 = 41m | col4 = 1.00")).toBe(true);
  });
  it("still rejects forged, reordered, single-word-fragment and over-fragmented quotes", () => {
    expect(quoteOccurs("BERT is trained on Common Crawl", text)).toBe(false);
    expect(quoteOccurs("English Wikipedia (2,500M words) ... BooksCorpus (800M words)", text)).toBe(false); // order
    expect(quoteOccurs("It does ... use dropout", text)).toBe(false); // the elision would hide "not"
    expect(quoteOccurs("not ... dropout", text)).toBe(false); // one-word fragments
    expect(quoteOccurs("a b ... c d ... e f ... g h ... i j", "a b c d e f g h i j")).toBe(false); // > 4 fragments
  });
});
