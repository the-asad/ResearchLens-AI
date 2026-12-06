import { describe, expect, it, vi } from "vitest";
import { capPerDocument, rankWithDocumentPrior } from "@/lib/rag/doc-ranking";
import { ask } from "@/lib/rag/pipeline";
import type { EmbeddingProvider } from "@/lib/rag/embeddings";
import type { ChunkHit, RetrievalStore } from "@/lib/rag/types";

describe("document-aware ranking primitives", () => {
  const c = (id: string, doc: string, score: number) => ({ item: id, doc, score });
  it("the prior lifts chunks of the most relevant document but keeps every candidate (recall-safe)", () => {
    const ranked = rankWithDocumentPrior([c("sib", "roberta", 0.80), c("ans", "bert", 0.78), c("x", "t5", 0.5)], new Map([["bert", 0.9], ["roberta", 0.6], ["t5", 0.2]]), 2);
    expect(ranked.map((r) => r.item)).toEqual(["ans", "sib", "x"]);
    expect(rankWithDocumentPrior([c("a", "d", 1)], new Map(), 2)).toHaveLength(1);
  });
  it("caps chunks per document in the head, keeping the rest afterwards", () => {
    const r = capPerDocument([c("a1", "A", 9), c("a2", "A", 8), c("a3", "A", 7), c("b1", "B", 6)], 2, 10);
    expect(r.map((x) => x.item)).toEqual(["a1", "a2", "b1", "a3"]);
  });
});

const PROJECT = "11111111-1111-4111-8111-111111111111";
const A = "22222222-2222-4222-8222-222222222222";
const B = "33333333-3333-4333-8333-333333333333";
const hit = (i: number, doc: string, sim: number, content: string): ChunkHit & { similarity: number } => ({ chunk_id: `c${i}`, document_id: doc, chunk_index: i, page_start: 1, page_end: 1, section_title: "S", section_kind: "body", content, similarity: sim });
const embedder: EmbeddingProvider = { model: "m", dimensions: 3, embedDocuments: async (t) => t.map(() => [1, 0, 0]), embedQuery: async () => [1, 0, 0] };
const store = (over: Partial<RetrievalStore> = {}): RetrievalStore => ({
  scope: async () => [{ id: A, title: "BERT", status: "ready" }, { id: B, title: "RoBERTa", status: "ready" }],
  dense: async () => [hit(0, B, 0.81, "RoBERTa describes BERT's corpus"), hit(1, A, 0.8, "BERT is trained on BooksCorpus"), hit(2, B, 0.7, "RoBERTa data"), hit(3, B, 0.69, "RoBERTa more")],
  lexical: vi.fn(async () => []),
  neighbors: async () => [],
  documentScores: vi.fn(async () => [{ document_id: A, similarity: 0.9 }, { document_id: B, similarity: 0.5 }]),
  ...over,
});

describe("pipeline ranking (Milestone 4)", () => {
  it("single-paper intent: applies the document prior, does not call lexical, passes the query's model", async () => {
    const s = store();
    const r = await ask({ store: s, embedder }, { query: "What corpora was BERT pre-trained on?", projectId: PROJECT, retrievalOnly: true });
    expect(r.debug.ranking).toBe("dense+doc-prior");
    expect(r.ranked[0].chunk_id).toBe("c1");
    expect(s.lexical).not.toHaveBeenCalled();
    expect(s.documentScores).toHaveBeenCalledWith(expect.objectContaining({ model: "m" }));
  });
  it("multi-paper intent: per-document cap instead of the prior", async () => {
    const s = store();
    const r = await ask({ store: s, embedder }, { query: "Compare how BERT and RoBERTa handle data", projectId: PROJECT, retrievalOnly: true });
    expect(r.debug.ranking).toBe("dense+doc-cap");
    expect(r.ranked.slice(0, 3).map((x) => x.document_id)).toEqual([B, A, B]);
    expect(s.documentScores).not.toHaveBeenCalled();
  });
  it("document scoring failure or missing document vectors degrade to plain dense order", async () => {
    const failing = await ask({ store: store({ documentScores: async () => Promise.reject(new Error("x")) }), embedder }, { query: "BERT corpora?", projectId: PROJECT, retrievalOnly: true });
    expect(failing.debug.ranking).toBe("dense");
    expect(failing.ranked[0].chunk_id).toBe("c0");
    const missing = await ask({ store: store({ documentScores: async () => [{ document_id: A, similarity: 0.9 }] }), embedder }, { query: "BERT corpora?", projectId: PROJECT, retrievalOnly: true });
    expect(missing.debug.ranking).toBe("dense");
  });
  it("document scores for documents outside the authorised scope are ignored", async () => {
    const r = await ask({ store: store({ documentScores: async () => [{ document_id: A, similarity: 0.9 }, { document_id: "44444444-4444-4444-8444-444444444444", similarity: 0.99 }] }), embedder }, { query: "BERT corpora?", projectId: PROJECT, retrievalOnly: true });
    expect(r.debug.documentsScored).toBe(1);
  });
});
