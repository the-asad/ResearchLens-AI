/**
 * Content-addressed embedding cache (L1 in-memory LRU + L2 durable store), used by the app, the
 * workers and the evaluation lab.
 *
 * Compatibility key = sha256 of { provider, model, dimensions, taskType, modality, configVersion,
 * contentHash }. A vector is reused only when ALL of these match, so changing any of them is a
 * guaranteed miss (never a silent cross-space comparison).
 *
 * Scope: every key is additionally bound to a `scope` (the owner id in production; the public
 * corpus id in the lab). Entries are never shared across tenants — see ADR 0010. The durable store
 * holds hashes and vectors only, never the text.
 */
import { createHash } from "node:crypto";
import { createLruCache } from "./cache";
import type { EmbeddingProvider } from "./embeddings";

export type TaskType = "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY";
export type Modality = "text" | "image";

export type EmbeddingSpec = {
  provider: string; // "gemini" | "local-onnx" | …
  model: string;
  dimensions: number;
  taskType: TaskType;
  modality: Modality;
  /** Bump when anything that changes the vector for the same text changes (e.g. the embedding-text template). */
  configVersion: string;
};

/** Canonical text for hashing: Unicode NFC only. Whitespace and case are preserved because they can change the embedding. */
export function canonicalText(text: string) {
  return text.normalize("NFC");
}

export function contentHash(text: string) {
  return createHash("sha256").update(canonicalText(text)).digest("hex");
}

export function cacheKey(spec: EmbeddingSpec, scope: string, hash: string) {
  return createHash("sha256")
    .update(JSON.stringify(["emb-v1", scope, spec.provider, spec.model, spec.dimensions, spec.taskType, spec.modality, spec.configVersion, hash]))
    .digest("hex");
}

/** Durable (L2) store. Implementations: Supabase table (production), JSONL file (lab), memory (tests). */
export type EmbeddingStore = {
  getMany(scope: string, keys: string[]): Promise<Map<string, number[]>>;
  putMany(scope: string, entries: { key: string; contentHash: string; vector: number[]; spec: EmbeddingSpec }[]): Promise<void>;
};

export type CacheStats = {
  requests: number; // vectors requested
  l1Hits: number;
  l2Hits: number;
  misses: number; // vectors embedded by the provider
  providerCalls: number; // provider invocations (batches)
  storeErrors: number; // L2 failures (the cache degrades to provider calls, never to wrong vectors)
};

export function newStats(): CacheStats {
  return { requests: 0, l1Hits: 0, l2Hits: 0, misses: 0, providerCalls: 0, storeErrors: 0 };
}

const l1 = createLruCache<number[]>(5000, 6 * 60 * 60 * 1000);
export function clearL1() {
  l1.clear();
}

/**
 * Wrap a provider with the cache. Order is preserved; duplicates within one call are embedded once.
 * If the durable store fails (unavailable / corrupt), the wrapper falls back to the provider and
 * counts `storeErrors` — it never returns a vector it cannot vouch for.
 */
export function withEmbeddingCache(
  provider: EmbeddingProvider,
  opts: { providerName: string; configVersion: string; scope: string; store?: EmbeddingStore; stats?: CacheStats; useL1?: boolean },
): EmbeddingProvider & { stats: CacheStats } {
  const stats = opts.stats ?? newStats();
  const spec = (taskType: TaskType): EmbeddingSpec => ({
    provider: opts.providerName, model: provider.model, dimensions: provider.dimensions, taskType, modality: "text", configVersion: opts.configVersion,
  });

  async function resolve(texts: string[], taskType: TaskType, compute: (missing: string[]) => Promise<number[][]>) {
    const s = spec(taskType);
    stats.requests += texts.length;
    const hashes = texts.map(contentHash);
    const keys = hashes.map((h) => cacheKey(s, opts.scope, h));
    const out = new Map<string, number[]>();

    if (opts.useL1 !== false) for (const k of keys) { const v = l1.get(k); if (v) out.set(k, v); }
    const afterL1 = [...new Set(keys.filter((k) => !out.has(k)))];
    stats.l1Hits += keys.filter((k) => out.has(k)).length;

    if (afterL1.length && opts.store) {
      try {
        const found = await opts.store.getMany(opts.scope, afterL1);
        for (const [k, v] of found) {
          if (Array.isArray(v) && v.length === s.dimensions && v.every(Number.isFinite)) {
            out.set(k, v);
            if (opts.useL1 !== false) l1.set(k, v);
          } else stats.storeErrors++; // corrupt entry: ignore, re-embed
        }
        stats.l2Hits += keys.filter((k) => afterL1.includes(k) && out.has(k)).length;
      } catch {
        stats.storeErrors++;
      }
    }

    const missingKeys = [...new Set(keys.filter((k) => !out.has(k)))];
    if (missingKeys.length) {
      const textByKey = new Map(keys.map((k, i) => [k, texts[i]]));
      const hashByKey = new Map(keys.map((k, i) => [k, hashes[i]]));
      stats.providerCalls++;
      const vecs = await compute(missingKeys.map((k) => textByKey.get(k)!));
      stats.misses += missingKeys.length;
      missingKeys.forEach((k, i) => { out.set(k, vecs[i]); if (opts.useL1 !== false) l1.set(k, vecs[i]); });
      if (opts.store) {
        try {
          await opts.store.putMany(opts.scope, missingKeys.map((k, i) => ({ key: k, contentHash: hashByKey.get(k)!, vector: vecs[i], spec: s })));
        } catch {
          stats.storeErrors++;
        }
      }
    }
    return keys.map((k) => out.get(k)!);
  }

  return {
    model: provider.model,
    dimensions: provider.dimensions,
    stats,
    embedDocuments: (texts) => resolve(texts, "RETRIEVAL_DOCUMENT", (m) => provider.embedDocuments(m)),
    embedQuery: async (text) => (await resolve([text], "RETRIEVAL_QUERY", async (m) => [await provider.embedQuery(m[0])]))[0],
  };
}

/**
 * Lookups the purge needs. Every implementation is owner-scoped. Any lookup may throw; the purge then
 * aborts (fail closed) rather than guessing that a fingerprint is unused.
 */
export type CachePurgeOps = {
  /** Content hashes of this document's chunks (phase 1 + phase 2 evidence). */
  chunkHashes(): Promise<string[]>;
  /** Fingerprint of this document's representation text (title + abstract), if recorded. */
  docRepHash(): Promise<string | null>;
  /** Which of `hashes` are still used by the owner's OTHER documents (chunks or document representations). */
  stillUsedElsewhere(hashes: string[]): Promise<Set<string>>;
  /** Delete the owner's RETRIEVAL_DOCUMENT cache rows with these content hashes. Returns rows deleted. */
  deleteHashes(hashes: string[]): Promise<number>;
};

export type CachePurgeResult = { status: "purged" | "nothing" | "aborted"; deleted: number };

/**
 * Remove cached document vectors that belonged ONLY to a deleted document — chunk vectors and the
 * document-representation vector — keeping any fingerprint another document of the same owner still
 * uses. Pure orchestration (unit-tested); fails closed: if any lookup fails, nothing is deleted.
 */
export async function purgeCacheEntries(ops: CachePurgeOps, log: (e: Record<string, unknown>) => void = () => {}): Promise<CachePurgeResult> {
  let candidates: string[];
  let keep: Set<string>;
  try {
    const [chunks, rep] = await Promise.all([ops.chunkHashes(), ops.docRepHash()]);
    candidates = [...new Set([...chunks, ...(rep ? [rep] : [])])];
    if (!candidates.length) return { status: "nothing", deleted: 0 };
    keep = await ops.stillUsedElsewhere(candidates);
  } catch {
    log({ event: "embedding_cache.purge_aborted", reason: "lookup_failed" });
    return { status: "aborted", deleted: 0 };
  }
  const purge = candidates.filter((h) => !keep.has(h));
  if (!purge.length) return { status: "nothing", deleted: 0 };
  const deleted = await ops.deleteHashes(purge);
  log({ event: "embedding_cache.purged", candidates: candidates.length, kept: candidates.length - purge.length, deleted });
  return { status: "purged", deleted };
}

/** In-memory store (tests). */
export function memoryStore(): EmbeddingStore & { size(): number } {
  const m = new Map<string, number[]>();
  return {
    async getMany(scope, keys) { return new Map(keys.filter((k) => m.has(`${scope}:${k}`)).map((k) => [k, m.get(`${scope}:${k}`)!])); },
    async putMany(scope, entries) { for (const e of entries) m.set(`${scope}:${e.key}`, e.vector); },
    size: () => m.size,
  };
}
