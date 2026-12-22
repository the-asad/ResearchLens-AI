/** Reusable evidence-engine stages (Milestone 5C): each stage tested on its own. No network. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  analyzeScopedQuery, authorizeScope, clearRerankCache, createTrace, expandEvidence, gradeCandidates, rankCandidates,
  retrieveCandidates, retrieveRanked, selectEvidence, validateGrounding, type AuthorizedScope,
} from "@/lib/rag/stages";
import { EmbeddingError, type EmbeddingProvider } from "@/lib/rag/embeddings";
import { AiUnavailableError } from "@/lib/ai/errors";
import type { Candidate, ChunkHit, RetrievalStore } from "@/lib/rag/types";

const P = "11111111-1111-4111-8111-111111111111";
const A = "22222222-2222-4222-8222-222222222222";
const B = "33333333-3333-4333-8333-333333333333";
const hit = (i: number, doc = A, content = `chunk ${i}`): ChunkHit => ({ chunk_id: `c${i}`, document_id: doc, chunk_index: i, page_start: i + 1, page_end: i + 1, section_title: "S", section_kind: "body", content });
const embedder: EmbeddingProvider = { model: "m", dimensions: 3, embedDocuments: async (t) => t.map(() => [1, 0, 0]), embedQuery: async () => [1, 0, 0] };
const store = (over: Partial<RetrievalStore> = {}): RetrievalStore => ({
  scope: async (p) => (p === P ? [{ id: A, title: "A", status: "ready" }, { id: B, title: "B", status: "ready" }] : null),
  dense: vi.fn(async () => [{ ...hit(0), similarity: 0.9 }, { ...hit(1, B), similarity: 0.8 }]),
  lexical: vi.fn(async () => [{ ...hit(7), rank: 0.4 }]),
  neighbors: async () => [],
  ...over,
});
const trace = () => createTrace({ query: "q", projectId: P }, "m");
async function scopeOf(s = store(), documentIds?: string[]): Promise<AuthorizedScope> {
  const r = await authorizeScope(s, { projectId: P, documentIds }, trace());
  if (!r.ok) throw new Error("scope");
  return r.scope;
}

beforeEach(() => clearRerankCache());

describe("authorizeScope", () => {
  it("rejects unknown projects and foreign documents before any retrieval", async () => {
    const s = store();
    expect(await authorizeScope(s, { projectId: "x" }, trace())).toMatchObject({ ok: false, status: "no_scope" });
    expect(await authorizeScope(s, { projectId: P, documentIds: ["foreign"] }, trace())).toMatchObject({ ok: false, status: "no_scope" });
    expect(s.dense).not.toHaveBeenCalled();
  });
  it("narrows to selected ready documents", async () => {
    const sc = await scopeOf(store(), [A]);
    expect([...sc.authorised]).toEqual([A]);
    expect(sc.documentIds).toEqual([A]);
  });
});

describe("analyzeScopedQuery", () => {
  it("cross-paper intent only when ≥ 2 papers are in scope", async () => {
    expect(analyzeScopedQuery("Compare BERT and RoBERTa", await scopeOf()).multiPaper).toBe(true);
    expect(analyzeScopedQuery("Compare BERT and RoBERTa", await scopeOf(store(), [A])).multiPaper).toBe(false);
  });
});

describe("retrieveCandidates", () => {
  it("dense first; lexical is not called when dense has in-scope hits", async () => {
    const s = store();
    const r = await retrieveCandidates({ store: s, embedder }, "q", await scopeOf(s), trace());
    expect(r.denseHits).toHaveLength(2);
    expect(s.lexical).not.toHaveBeenCalled();
    expect(r.queryVector).toBeTruthy();
  });
  it("embedding outage → dense unavailable → lexical fallback; out-of-scope rows are dropped", async () => {
    const failing = { ...embedder, embedQuery: async () => { throw new EmbeddingError("down", "transient"); } };
    const s = store({ lexical: vi.fn(async () => [{ ...hit(7), rank: 0.4 }, { ...hit(8, "foreign"), rank: 0.3 }]) });
    const t = trace();
    const r = await retrieveCandidates({ store: s, embedder: failing }, "q", await scopeOf(s), t);
    expect(t.debug.denseStatus).toBe("unavailable");
    expect(r.lexicalHits.map((h) => h.chunk_id)).toEqual(["c7"]);
  });
});

describe("rankCandidates", () => {
  it("lexical-fallback ordering when there are no dense hits", async () => {
    const t = trace();
    const ranked = await rankCandidates({ store: store(), embedder }, { denseHits: [], lexicalHits: [{ ...hit(7), rank: 0.4 }], queryVector: null }, analyzeScopedQuery("q", await scopeOf()), await scopeOf(), t);
    expect(ranked.map((c) => c.chunk_id)).toEqual(["c7"]);
    expect(t.debug.ranking).toBe("lexical-fallback");
  });
  it("multi-paper intent uses the per-paper cap and never calls document scoring", async () => {
    const documentScores = vi.fn(async () => []);
    const s = store({ documentScores });
    const t = trace();
    await rankCandidates({ store: s, embedder }, { denseHits: [{ ...hit(0), similarity: 0.9 }], lexicalHits: [], queryVector: "[1]" }, analyzeScopedQuery("Compare BERT and RoBERTa", await scopeOf(s)), await scopeOf(s), t);
    expect(t.debug.ranking).toBe("dense+doc-cap");
    expect(documentScores).not.toHaveBeenCalled();
  });
});

describe("gradeCandidates + selectEvidence", () => {
  const pool = (): Candidate[] => [0, 1, 2].map((i) => ({ ...hit(i), rrf: 0, fusedRank: i + 1 }));
  it("no grader → fusion fallback, WEAK sufficiency (deterministic)", async () => {
    const t = trace();
    const sc = await scopeOf(store(), [A]);
    const g = await gradeCandidates({}, "q", pool(), sc, t);
    expect(g).toEqual({ mode: "fusion_fallback", providerOutage: false });
    expect(selectEvidence(pool(), analyzeScopedQuery("q", sc), g, t).sufficiency).toBe("WEAK");
  });
  it("grader outage is classified so generation can be skipped", async () => {
    const g = await gradeCandidates({ rerank: async () => { throw new AiUnavailableError([{ provider: "gemini", model: "x", errorKind: "transient" }]); } }, "q", pool(), await scopeOf(), trace());
    expect(g).toEqual({ mode: "fusion_fallback", providerOutage: true });
  });
  it("grades drive sufficiency: best grade ≤ 1 → INSUFFICIENT", async () => {
    const p = pool();
    const t = trace();
    const sc = await scopeOf(store(), [A]);
    const g = await gradeCandidates({ rerank: async (_q, c) => ({ grades: Object.fromEntries(c.map((x) => [x.id, 1])), meta: { provider: "f", model: "f", fallbackUsed: false, latencyMs: 1 } }) }, "q", p, sc, t);
    expect(selectEvidence(p, analyzeScopedQuery("q", sc), g, t).sufficiency).toBe("INSUFFICIENT");
    expect(t.debug.usage.rerankCalls).toBe(1);
  });
});

describe("expandEvidence and validateGrounding", () => {
  it("evidence keeps provenance (document, title, pages, section, multimodal details)", async () => {
    const s = store({ details: async (ids) => ids.map((id) => ({ chunk_id: id, content_type: "table", derivation: "table_model", structured: { cells: [] }, bbox: null, has_asset: false, confidence: 0.9 })) });
    const sel: Candidate[] = [{ ...hit(0), rrf: 0, fusedRank: 1 }];
    const ev = await expandEvidence(s, sel, sel, await scopeOf(s), trace());
    expect(ev[0]).toMatchObject({ evidenceId: "E1", documentId: A, documentTitle: "A", pageStart: 1, section: "S", contentType: "table", derivation: "table_model", confidence: 0.9 });
  });
  it("drops fabricated citations and abstains when nothing valid remains", async () => {
    const sc = await scopeOf();
    const ev = [{ evidenceId: "E1", chunkId: "c0", documentId: A, documentTitle: "A", pageStart: 1, pageEnd: 1, section: "S", content: "h = 8 heads", role: "primary" as const }];
    const meta = { provider: "f", model: "f", fallbackUsed: false, latencyMs: 1 };
    expect(validateGrounding({ answerable: true, answer: "", sentences: [{ text: "x", evidenceIds: ["E9"] }], meta }, ev, sc, trace())).toEqual({ status: "insufficient", reason: "no_valid_citations" });
    expect(validateGrounding({ answerable: true, answer: "", sentences: [{ text: "It uses 8 heads.", evidenceIds: ["E1"] }], meta }, ev, sc, trace()).status).toBe("answered");
  });
});

describe("retrieveRanked (claim verification / comparison entry point)", () => {
  it("authorises, analyses, retrieves and ranks — and has no grader or generator to call", async () => {
    const r = await retrieveRanked({ store: store(), embedder }, { query: "heads", projectId: P });
    expect(r.ok && r.ranked.map((c) => c.chunk_id)).toEqual(["c0", "c1"]);
    expect(r.trace.debug.rerankMode).toBe("skipped");
    expect(r.trace.debug.usage.llmRequests).toBe(0);
    const denied = await retrieveRanked({ store: store(), embedder }, { query: "heads", projectId: "other" });
    expect(denied).toMatchObject({ ok: false, status: "no_scope" });
  });
});
