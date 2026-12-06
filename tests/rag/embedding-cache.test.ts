import { beforeEach, describe, expect, it, vi } from "vitest";
import { cacheKey, clearL1, contentHash, memoryStore, purgeCacheEntries, withEmbeddingCache, type CachePurgeOps, type EmbeddingSpec, type EmbeddingStore } from "@/lib/rag/embedding-cache";
import type { EmbeddingProvider } from "@/lib/rag/embeddings";

const base: EmbeddingSpec = { provider: "gemini", model: "gemini-embedding-2", dimensions: 3, taskType: "RETRIEVAL_DOCUMENT", modality: "text", configVersion: "v1" };
const provider = (model = "gemini-embedding-2", dimensions = 3) => {
  const embedDocuments = vi.fn(async (t: string[]) => t.map((x) => [x.length, 1, 0].slice(0, dimensions)));
  const embedQuery = vi.fn(async (t: string) => [t.length, 0, 1].slice(0, dimensions));
  return { model, dimensions, embedDocuments, embedQuery } satisfies EmbeddingProvider;
};

beforeEach(() => clearL1());

describe("cache key compatibility", () => {
  const h = contentHash("Self-attention");
  it.each([
    ["model", { model: "gemini-embedding-001" }],
    ["dimensions", { dimensions: 1536 }],
    ["task type", { taskType: "RETRIEVAL_QUERY" as const }],
    ["modality", { modality: "image" as const }],
    ["config version", { configVersion: "v2" }],
    ["provider", { provider: "local-onnx" }],
  ])("changing %s changes the key", (_n, change) => {
    expect(cacheKey({ ...base, ...change }, "owner-a", h)).not.toBe(cacheKey(base, "owner-a", h));
  });
  it("changing content or scope changes the key", () => {
    expect(cacheKey(base, "owner-a", contentHash("Self-attention."))).not.toBe(cacheKey(base, "owner-a", h));
    expect(cacheKey(base, "owner-b", h)).not.toBe(cacheKey(base, "owner-a", h));
  });
  it("case and whitespace are significant; only NFC is normalised", () => {
    expect(contentHash("BERT")).not.toBe(contentHash("bert"));
    expect(contentHash("a  b")).not.toBe(contentHash("a b"));
    expect(contentHash("é")).toBe(contentHash("é"));
  });
});

describe("withEmbeddingCache", () => {
  it("reuses durable vectors across 'restarts' (new wrapper, cleared L1) and counts stats", async () => {
    const store = memoryStore();
    const p1 = provider();
    const c1 = withEmbeddingCache(p1, { providerName: "gemini", configVersion: "v1", scope: "owner-a", store });
    await c1.embedDocuments(["alpha", "beta", "alpha"]);
    expect(p1.embedDocuments).toHaveBeenCalledTimes(1);
    expect(p1.embedDocuments.mock.calls[0][0]).toEqual(["alpha", "beta"]); // in-call duplicates embedded once
    expect(c1.stats).toMatchObject({ requests: 3, misses: 2, providerCalls: 1 });

    clearL1(); // simulate process restart
    const p2 = provider();
    const c2 = withEmbeddingCache(p2, { providerName: "gemini", configVersion: "v1", scope: "owner-a", store });
    const v = await c2.embedDocuments(["beta", "alpha"]);
    expect(p2.embedDocuments).not.toHaveBeenCalled();
    expect(v).toEqual([[4, 1, 0], [5, 1, 0]]);
    expect(c2.stats).toMatchObject({ requests: 2, l2Hits: 2, misses: 0, providerCalls: 0 });

    const c3 = withEmbeddingCache(p2, { providerName: "gemini", configVersion: "v1", scope: "owner-a", store });
    await c3.embedDocuments(["beta"]);
    expect(c3.stats).toMatchObject({ l1Hits: 1, l2Hits: 0 });
  });

  it("never reuses across owners, models, dimensions, task types or config versions", async () => {
    const store = memoryStore();
    await withEmbeddingCache(provider(), { providerName: "gemini", configVersion: "v1", scope: "owner-a", store }).embedDocuments(["alpha"]);
    clearL1();
    const variants = [
      { p: provider(), scope: "owner-b", cfg: "v1" },
      { p: provider("other-model"), scope: "owner-a", cfg: "v1" },
      { p: provider("gemini-embedding-2", 2), scope: "owner-a", cfg: "v1" },
      { p: provider(), scope: "owner-a", cfg: "v2" },
    ];
    for (const { p, scope, cfg } of variants) {
      await withEmbeddingCache(p, { providerName: "gemini", configVersion: cfg, scope, store }).embedDocuments(["alpha"]);
      expect(p.embedDocuments).toHaveBeenCalledTimes(1);
    }
    const q = provider();
    await withEmbeddingCache(q, { providerName: "gemini", configVersion: "v1", scope: "owner-a", store }).embedQuery("alpha");
    expect(q.embedQuery).toHaveBeenCalledTimes(1); // query task type ≠ document task type
  });

  it("degrades to the provider when the durable store fails or returns corrupt vectors", async () => {
    const broken: EmbeddingStore = { getMany: async () => Promise.reject(new Error("down")), putMany: async () => Promise.reject(new Error("down")) };
    const p = provider();
    const c = withEmbeddingCache(p, { providerName: "gemini", configVersion: "v1", scope: "s", store: broken });
    expect(await c.embedDocuments(["x"])).toEqual([[1, 1, 0]]);
    expect(c.stats.storeErrors).toBe(2);

    const corrupt: EmbeddingStore = { getMany: async (_s, keys) => new Map(keys.map((k) => [k, [1, 2]])), putMany: async () => {} };
    const p2 = provider();
    const c2 = withEmbeddingCache(p2, { providerName: "gemini", configVersion: "v1", scope: "s", store: corrupt, useL1: false });
    expect(await c2.embedDocuments(["yy"])).toEqual([[2, 1, 0]]);
    expect(p2.embedDocuments).toHaveBeenCalledTimes(1);
    expect(c2.stats.storeErrors).toBe(1);
  });
});

describe("purgeCacheEntries (document deletion)", () => {
  const ops = (over: Partial<CachePurgeOps> = {}) => {
    const deleted: string[][] = [];
    const o: CachePurgeOps = {
      chunkHashes: async () => ["h1", "h2", "shared"],
      docRepHash: async () => "rep",
      stillUsedElsewhere: async () => new Set(["shared"]),
      deleteHashes: async (h) => (deleted.push(h), h.length),
      ...over,
    };
    return { o, deleted };
  };
  it("deletes chunk vectors AND the document-representation vector, keeping hashes another document still uses", async () => {
    const { o, deleted } = ops();
    expect(await purgeCacheEntries(o)).toEqual({ status: "purged", deleted: 3 });
    expect(deleted).toEqual([["h1", "h2", "rep"]]);
  });
  it("keeps the document-representation vector when another document of the owner has the same representation", async () => {
    const { o, deleted } = ops({ stillUsedElsewhere: async () => new Set(["rep"]) });
    await purgeCacheEntries(o);
    expect(deleted[0]).not.toContain("rep");
  });
  it("documents without a recorded representation fingerprint still purge their chunk vectors", async () => {
    const { o, deleted } = ops({ docRepHash: async () => null, stillUsedElsewhere: async () => new Set() });
    await purgeCacheEntries(o);
    expect(deleted).toEqual([["h1", "h2", "shared"]]);
  });
  it.each(["chunkHashes", "docRepHash", "stillUsedElsewhere"] as const)("fails closed: if %s fails, nothing is deleted and only safe metadata is logged", async (failing) => {
    const { o, deleted } = ops({ [failing]: async () => { throw new Error("db down: secret detail"); } });
    const logs: Record<string, unknown>[] = [];
    expect(await purgeCacheEntries(o, (e) => logs.push(e))).toEqual({ status: "aborted", deleted: 0 });
    expect(deleted).toEqual([]);
    expect(JSON.stringify(logs)).not.toMatch(/secret detail|h1|rep/);
    expect(logs).toEqual([{ event: "embedding_cache.purge_aborted", reason: "lookup_failed" }]);
  });
  it("nothing to purge when every hash is still used elsewhere", async () => {
    const { o, deleted } = ops({ stillUsedElsewhere: async (h) => new Set(h) });
    expect(await purgeCacheEntries(o)).toEqual({ status: "nothing", deleted: 0 });
    expect(deleted).toEqual([]);
  });
});
