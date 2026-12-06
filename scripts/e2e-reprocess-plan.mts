/**
 * Zero-API planning for a controlled reprocess of one existing document.
 *   npx tsx --env-file=.env.local scripts/e2e-reprocess-plan.mts <document-id> <local-copy.pdf> [--seed]
 * 1. Rebuilds the exact phase-1 embedding text of every STORED chunk (title + section path + content,
 *    template = EMBEDDING.CONFIG_VERSION) and compares it with a fresh phase-1 extraction of the same PDF.
 * 2. Counts owner-scoped cache coverage and the NEW embedding calls a reprocess would make
 *    (phase-1 chunks + document vector, phase-2 Docling units from the cached Docling output).
 * 3. With --seed: copies the already-stored chunk vectors into the owner's cache (no provider calls),
 *    only for chunks whose rebuilt text matches the fresh extraction exactly.
 */
import { readFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { connect } from "./lib/pg.mjs";
import { extractPdf } from "../src/lib/rag/pdf/extract";
import { chunkBlocks, embeddingText } from "../src/lib/rag/chunker";
import { cacheKey, contentHash } from "../src/lib/rag/embedding-cache";
import { documentRepresentation } from "../src/lib/rag/doc-representation";
import { buildEvidenceUnits } from "../src/lib/rag/multimodal";
import { EMBEDDING } from "../src/lib/rag/config";
import type { DocIntelResult } from "../src/lib/rag/docintel";

const [docId, pdfPath] = process.argv.slice(2);
const seed = process.argv.includes("--seed");
const db = await connect();
const [doc] = (await db.query("select id, owner_id, title, original_filename from public.documents where id = $1", [docId])).rows;
if (!doc) throw new Error("document not found");
const stored = (await db.query("select chunk_index, content, metadata, embedding::text as embedding, embedding_model from public.document_chunks where document_id = $1 and derivation = 'pdf_text' order by chunk_index", [docId])).rows;

const spec = { provider: "gemini", model: "gemini-embedding-2", dimensions: 768, taskType: "RETRIEVAL_DOCUMENT" as const, modality: "text" as const, configVersion: EMBEDDING.CONFIG_VERSION };
const title = doc.title ?? doc.original_filename.replace(/\.pdf$/i, "");
const rebuilt = stored.map((c) => embeddingText(title, { sectionPath: (c.metadata?.section_path ?? []) as string[], content: c.content }));

// Fresh phase-1 extraction (exactly what processDocument would compute).
const extracted = await extractPdf(new Uint8Array(await readFile(pdfPath)));
const fresh = chunkBlocks(extracted.blocks).map((c) => embeddingText(extracted.title ?? title, c));
const freshSet = new Set(fresh.map(contentHash));
const matching = rebuilt.filter((t) => freshSet.has(contentHash(t)));
const docRep = documentRepresentation(extracted.title ?? title, extracted.blocks);

// Phase-2 units from the cached Docling output of the same PDF (prose: ocr_only, as in production).
const dl = existsSync("eval/cache/docling/transformer.json") ? (JSON.parse(readFileSync("eval/cache/docling/transformer.json", "utf8")) as DocIntelResult) : null;
const phase2 = dl ? buildEvidenceUnits(dl, extracted.title ?? title, { kind: "paper", prose: "ocr_only" }).units : [];

const keys = (texts: string[]) => texts.map((t) => cacheKey(spec, doc.owner_id, contentHash(t)));
const cached = async (texts: string[]) => {
  if (!texts.length) return 0;
  const r = await db.query("select count(*)::int as n from public.embedding_cache where owner_id = $1 and cache_key = any($2)", [doc.owner_id, keys(texts)]);
  return r.rows[0].n as number;
};
const before = { phase1: await cached(fresh), docVector: await cached([docRep]), phase2: await cached(phase2.map((u) => u.embedText)) };

let seeded = 0;
if (seed) {
  const freshHashes = new Set(fresh.map(contentHash));
  await db.query("begin");
  for (const [i, c] of stored.entries()) {
    const h = contentHash(rebuilt[i]);
    if (!freshHashes.has(h) || c.embedding_model !== "gemini-embedding-2") continue;
    const r = await db.query(
      `insert into public.embedding_cache (owner_id, cache_key, content_hash, provider, model, dimensions, task_type, modality, config_version, embedding)
       values ($1, $2, $3, 'gemini', 'gemini-embedding-2', 768, 'RETRIEVAL_DOCUMENT', 'text', $4, $5::extensions.vector) on conflict do nothing`,
      [doc.owner_id, cacheKey(spec, doc.owner_id, h), h, EMBEDDING.CONFIG_VERSION, c.embedding],
    );
    seeded += r.rowCount ?? 0;
  }
  await db.query("commit");
}
const after = { phase1: await cached(fresh), docVector: await cached([docRep]), phase2: await cached(phase2.map((u) => u.embedText)) };
await db.end();

const types = phase2.reduce<Record<string, number>>((m, u) => ((m[u.contentType] = (m[u.contentType] ?? 0) + 1), m), {});
console.log(JSON.stringify({
  storedPhase1Chunks: stored.length,
  freshPhase1Chunks: fresh.length,
  storedChunksWhoseRebuiltTextMatchesFreshExtraction: matching.length,
  cacheCoverageBeforeSeed: before,
  seededRows: seeded,
  cacheCoverageAfter: after,
  expectedNewEmbeddingCalls: {
    phase1Chunks: fresh.length - after.phase1,
    documentVector: 1 - after.docVector,
    phase2DoclingUnits: phase2.length - after.phase2,
    phase2UnitTypes: types,
    total: fresh.length - after.phase1 + (1 - after.docVector) + phase2.length - after.phase2,
  },
}, null, 1));
