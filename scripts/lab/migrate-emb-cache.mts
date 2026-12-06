/**
 * One-off, zero-API migration of the Milestone 3 lab cache (eval/cache/emb/<model>.jsonl keyed by
 * sha1(role \0 text)) into the content-addressed store. Regenerates the exact texts each earlier
 * experiment embedded, looks up their old keys and re-stores the vectors under compatibility keys.
 */
import { createHash } from "node:crypto";
import { readFileSync, existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { STRATEGIES } from "./chunking.mjs";
import { embedders, LAB_SCOPE } from "./embedders.mjs";
import { fileEmbeddingStore } from "./embed-store.mjs";
import { cacheKey, contentHash } from "../../src/lib/rag/embedding-cache";
import { embeddingText } from "../../src/lib/rag/chunker";
import type { Block } from "../../src/lib/rag/pdf/types";

const sha1 = (s: string) => createHash("sha1").update(s).digest("hex");
const manifest = JSON.parse(await readFile("eval/corpus/manifest.json", "utf8")) as { papers: { key: string; title: string }[] };
const titles = new Map(manifest.papers.map((p) => [p.key, p.title]));
const questions = (JSON.parse(await readFile("eval/datasets/multi-paper-v1.json", "utf8")) as { questions: { question: string }[] }).questions.map((q) => q.question);
const blocks = new Map(manifest.papers.map((p) => [p.key, (JSON.parse(readFileSync(`eval/cache/extract/${p.key}.json`, "utf8")) as { blocks: Block[] }).blocks]));

const docTexts = new Map<string, string[]>(); // strategy → texts
for (const s of STRATEGIES) {
  try {
    docTexts.set(s.id, manifest.papers.flatMap((p) => s.build(p.key, blocks.get(p.key)!)).map((u) => embeddingText(titles.get(u.paper) ?? null, u)));
  } catch { /* docling strategies need cached Docling output */ }
}

for (const e of embedders()) {
  const oldFile = `eval/cache/emb/${e.id.replace(/[^a-z0-9.-]/gi, "_")}.jsonl`;
  if (!existsSync(oldFile)) continue;
  const old = new Map<string, number[]>();
  for (const line of readFileSync(oldFile, "utf8").split("\n")) if (line) { const [k, v] = JSON.parse(line); old.set(k, v); }
  const store = fileEmbeddingStore(e.id);
  const clip = (t: string) => (t.length > e.maxTokens * 4 ? t.slice(0, e.maxTokens * 4) : t);
  const spec = (taskType: "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY") => ({ provider: e.runtime === "api" ? "gemini" : "local-onnx", model: e.id === "gemini-embedding-2@768" ? "gemini-embedding-2" : (e as unknown as { id: string }).id, dimensions: e.dims, taskType, modality: "text" as const, configVersion: e.configVersion });
  const report: Record<string, string> = {};
  for (const [strategy, texts] of [...docTexts.entries(), ["queries", questions] as [string, string[]]]) {
    const role = strategy === "queries" ? "query" : "document";
    const entries = [];
    let found = 0;
    const uniq = [...new Set(texts.map((t) => (role === "document" ? clip(t) : t)))];
    for (const t of uniq) {
      const v = old.get(sha1(`${role}\u0000${t}`));
      if (!v) continue;
      found++;
      const s = spec(role === "query" ? "RETRIEVAL_QUERY" : "RETRIEVAL_DOCUMENT");
      entries.push({ key: cacheKey(s, LAB_SCOPE, contentHash(t)), contentHash: contentHash(t), vector: v, spec: s });
    }
    await store.putMany(LAB_SCOPE, entries);
    report[strategy] = `${found}/${uniq.length}`;
  }
  console.log(e.id, JSON.stringify(report), "store size", store.count(LAB_SCOPE));
}
