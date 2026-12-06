# ADR 0010 — Persistent, content-addressed, owner-scoped embedding cache

**Context.** Milestone 3 exhausted Gemini's free daily embedding quota (each batch item counts as one request; ~1k/day). Caches then were an in-process LRU (lost on restart, lower-cased queries — unsafe), per-document reuse inside the indexer, and a lab-only file cache keyed by `sha1(role+text)` with no model/dims/config in the key.

**Decision.** One cache module (`src/lib/rag/embedding-cache.ts`) used by the app, workers and lab:
- **Key** = sha256(`provider, model, dimensions, taskType, modality, configVersion, scope, contentHash`), where `contentHash` = sha256 of NFC-normalised text (case and whitespace preserved — they change embeddings). Any change → guaranteed miss; a vector can never be reused across models, dimensions, task types (query vs document) or embedding-text templates (`EMBEDDING.CONFIG_VERSION`).
- **L1** in-memory LRU (6 h); **L2** durable store: `public.embedding_cache` in production (service role only, RLS on, no user grants or policies, vectors + hashes only, `vector_dims = dimensions` enforced), JSONL files in the lab.
- **Scope = owner id** in production. Entries are never shared across tenants. Cross-tenant dedup would save little (users rarely upload byte-identical private text) and would create a side channel: a cache hit (faster, no quota use) would reveal that *someone else* embedded the same text. The lab uses the public-corpus scope.
- Corrupt or unavailable L2 → re-embed and count `storeErrors`; never return an unverified vector.
- Lifecycle: rows cascade on account deletion; deleting a document purges its chunk vectors **and** its
  document-representation vector (fingerprint `processing_metadata.doc_rep_hash`, recorded at ingestion)
  unless another of the owner's documents still uses the same hash (documents deleted together with a
  project do not count). The purge fails closed: if any lookup fails, nothing is deleted and only an event
  name is logged. Papers processed before this fingerprint existed purge their chunk vectors only until
  their next reprocess.

**Evidence.** Zero-API migration of the Milestone 3 lab cache: 782/782 production-chunk and 45/45 question vectors carried over for Gemini (all 7 strategies for bge-base). All Milestone 4 ranking experiments ran with 0 new chunk embeddings. Tests prove invalidation on model / dims / task type / modality / config / content / scope change, reuse across a simulated restart, and safe degradation.

**Trade-offs.** One more table to manage; L2 adds a DB round trip on cold queries (one indexed lookup). No cross-tenant savings by design.

**Reconsider when** a public/shared corpus feature exists (then a separate, explicitly public scope could be shared safely).
