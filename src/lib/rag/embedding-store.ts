import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { toPgVector } from "./embeddings";
import type { EmbeddingStore } from "./embedding-cache";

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

/**
 * Remove cached document vectors that belonged ONLY to a deleted document (content hashes still used
 * by another of the owner's documents are kept). Call before the document's chunks are deleted.
 */
export async function purgeEmbeddingCacheForDocument(ownerId: string, documentId: string) {
  const admin = createAdminClient();
  const { data: mine } = await admin.from("document_chunks").select("metadata").eq("owner_id", ownerId).eq("document_id", documentId);
  const hashes = [...new Set((mine ?? []).map((c) => (c.metadata as { content_hash?: string } | null)?.content_hash).filter((h): h is string => !!h))];
  if (!hashes.length) return 0;
  const { data: others } = await admin
    .from("document_chunks")
    .select("metadata")
    .eq("owner_id", ownerId)
    .neq("document_id", documentId)
    .in("metadata->>content_hash", hashes);
  const stillUsed = new Set((others ?? []).map((c) => (c.metadata as { content_hash?: string } | null)?.content_hash));
  const purge = hashes.filter((h) => !stillUsed.has(h));
  if (!purge.length) return 0;
  const { error, count } = await admin.from("embedding_cache").delete({ count: "exact" }).eq("owner_id", ownerId).eq("task_type", "RETRIEVAL_DOCUMENT").in("content_hash", purge);
  if (error) throw new Error("embedding cache purge failed");
  return count ?? 0;
}
