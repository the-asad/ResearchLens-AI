import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { toPgVector } from "./embeddings";
import { purgeCacheEntries, type CachePurgeOps, type EmbeddingStore } from "./embedding-cache";

/**
 * Durable L2 embedding store in Postgres (public.embedding_cache, service role only).
 * The `scope` is the owner id: every read and write is filtered by it, so a vector can only be
 * reused for the same owner. Only hashes and vectors are stored — never text.
 */
export function supabaseEmbeddingStore(): EmbeddingStore {
  const admin = createAdminClient();
  const isUuid = (s: string) => /^[0-9a-f-]{36}$/.test(s);
  return {
    async getMany(scope, keys) {
      if (!isUuid(scope) || !keys.length) return new Map();
      const out = new Map<string, number[]>();
      for (let i = 0; i < keys.length; i += 200) {
        const { data, error } = await admin
          .from("embedding_cache")
          .select("cache_key, embedding")
          .eq("owner_id", scope)
          .in("cache_key", keys.slice(i, i + 200));
        if (error) throw new Error("embedding cache read failed");
        for (const r of data ?? []) out.set(r.cache_key, JSON.parse(r.embedding) as number[]);
      }
      return out;
    },
    async putMany(scope, entries) {
      if (!isUuid(scope) || !entries.length) return;
      const rows = entries.map((e) => ({
        owner_id: scope, cache_key: e.key, content_hash: e.contentHash, provider: e.spec.provider, model: e.spec.model,
        dimensions: e.spec.dimensions, task_type: e.spec.taskType, modality: e.spec.modality, config_version: e.spec.configVersion,
        embedding: toPgVector(e.vector),
      }));
      const { error } = await admin.from("embedding_cache").upsert(rows, { onConflict: "owner_id,cache_key", ignoreDuplicates: true });
      if (error) throw new Error("embedding cache write failed");
    },
  };
}

const BATCH = 100; // keep PostgREST `in (...)` filters well under URL limits

/**
 * Production wiring: service-role client, every query filtered by the owner. Call before the document's
 * chunks are deleted. `deletingDocumentIds` (a project deletion) are not counted as "still using" a hash.
 */
export async function purgeEmbeddingCacheForDocument(ownerId: string, documentId: string, deletingDocumentIds: string[] = [documentId]) {
  const admin = createAdminClient();
  const ids = [...new Set([documentId, ...deletingDocumentIds])];
  if (!ids.every((id) => /^[0-9a-f-]{36}$/.test(id))) throw new Error("invalid document id");
  const deleting = `(${ids.join(",")})`;
  const hashOf = (m: unknown, key: string) => (m as Record<string, unknown> | null)?.[key];
  const ops: CachePurgeOps = {
    async chunkHashes() {
      const { data, error } = await admin.from("document_chunks").select("metadata").eq("owner_id", ownerId).eq("document_id", documentId);
      if (error) throw new Error("lookup failed");
      return (data ?? []).map((c) => hashOf(c.metadata, "content_hash")).filter((h): h is string => typeof h === "string");
    },
    async docRepHash() {
      const { data, error } = await admin.from("documents").select("processing_metadata").eq("owner_id", ownerId).eq("id", documentId).maybeSingle();
      if (error) throw new Error("lookup failed");
      const h = hashOf(data?.processing_metadata, "doc_rep_hash");
      return typeof h === "string" ? h : null;
    },
    async stillUsedElsewhere(hashes) {
      const used = new Set<string>();
      for (let i = 0; i < hashes.length; i += BATCH) {
        const part = hashes.slice(i, i + BATCH);
        const chunks = await admin.from("document_chunks").select("metadata").eq("owner_id", ownerId).not("document_id", "in", deleting).in("metadata->>content_hash", part);
        if (chunks.error) throw new Error("lookup failed");
        for (const c of chunks.data ?? []) used.add(String(hashOf(c.metadata, "content_hash")));
        const docs = await admin.from("documents").select("processing_metadata").eq("owner_id", ownerId).not("id", "in", deleting).in("processing_metadata->>doc_rep_hash", part);
        if (docs.error) throw new Error("lookup failed");
        for (const d of docs.data ?? []) used.add(String(hashOf(d.processing_metadata, "doc_rep_hash")));
      }
      return used;
    },
    async deleteHashes(hashes) {
      let total = 0;
      for (let i = 0; i < hashes.length; i += BATCH) {
        const { error, count } = await admin
          .from("embedding_cache")
          .delete({ count: "exact" })
          .eq("owner_id", ownerId)
          .eq("task_type", "RETRIEVAL_DOCUMENT")
          .in("content_hash", hashes.slice(i, i + BATCH));
        if (error) throw new Error("embedding cache purge failed");
        total += count ?? 0;
      }
      return total;
    },
  };
  return purgeCacheEntries(ops, (e) => console.info(JSON.stringify({ ...e, documentId })));
}
