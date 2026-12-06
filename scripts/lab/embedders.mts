/**
 * Embedding models under test, all behind the production content-addressed cache
 * (src/lib/rag/embedding-cache.ts) with a durable file store scoped to the public corpus.
 * Every model has its own vector space; vectors are only compared within one model.
 */
import { env, pipeline, type FeatureExtractionPipeline } from "@huggingface/transformers";
import { createGeminiEmbeddingProvider, type EmbeddingProvider } from "../../src/lib/rag/embeddings";
import { withEmbeddingCache, newStats, type CacheStats } from "../../src/lib/rag/embedding-cache";
import { EMBEDDING } from "../../src/lib/rag/config";
import { fileEmbeddingStore } from "./embed-store.mjs";

env.cacheDir = "eval/cache/hf";
export const LAB_SCOPE = "corpus:researchlens-lm-attention-v1";

export type Embedder = {
  id: string;
  dims: number;
  maxTokens: number;
  license: string;
  sizeMB: number;
  runtime: "api" | "local-onnx";
  configVersion: string;
  stats: CacheStats;
  embed(texts: string[], role: "query" | "document"): Promise<number[][]>;
};

function wrap(id: string, base: EmbeddingProvider, providerName: string, configVersion: string, meta: Omit<Embedder, "id" | "dims" | "embed" | "configVersion" | "stats">): Embedder {
  const stats = newStats();
  const cached = withEmbeddingCache(base, { providerName, configVersion, scope: LAB_SCOPE, store: fileEmbeddingStore(id), stats });
  return {
    id, dims: base.dimensions, configVersion, stats, ...meta,
    async embed(texts, role) {
      if (role === "document") return cached.embedDocuments(texts);
      const out: number[][] = [];
      for (const t of texts) out.push(await cached.embedQuery(t));
      return out;
    },
  };
}

function localProvider(model: string, dims: number, opts: { pooling: "cls" | "mean"; q: string; d: string; maxTokens: number }): EmbeddingProvider {
  let pipe: FeatureExtractionPipeline | undefined;
  const run = async (texts: string[], prefix: string) => {
    pipe ??= (await pipeline("feature-extraction", model, { dtype: "q8" })) as FeatureExtractionPipeline;
    const out: number[][] = [];
    const bs = opts.maxTokens > 512 ? 2 : 16; // long-context models: small batches bound attention memory
    for (let i = 0; i < texts.length; i += bs) {
      const t = await pipe(texts.slice(i, i + bs).map((x) => prefix + x), { pooling: opts.pooling, normalize: true });
      out.push(...(t.tolist() as number[][]));
    }
    return out;
  };
  return { model, dimensions: dims, embedDocuments: (t) => run(t, opts.d), embedQuery: async (t) => (await run([t], opts.q))[0] };
}

function local(id: string, model: string, dims: number, opts: { pooling: "cls" | "mean"; q: string; d: string; maxTokens: number; license: string; sizeMB: number }): Embedder {
  // The instruction prefixes and pooling change the vector for the same text → part of the config version.
  const cfg = `${EMBEDDING.CONFIG_VERSION}|q=${opts.q}|d=${opts.d}|pool=${opts.pooling}|q8`;
  return wrap(id, localProvider(model, dims, opts), "local-onnx", cfg, { maxTokens: opts.maxTokens, license: opts.license, sizeMB: opts.sizeMB, runtime: "local-onnx" });
}

let geminiBase: EmbeddingProvider | undefined;
export function embedders(): Embedder[] {
  geminiBase ??= createGeminiEmbeddingProvider(process.env.GEMINI_API_KEY ?? "", { batchSize: 50 });
  return [
    wrap("gemini-embedding-2@768", geminiBase, "gemini", EMBEDDING.CONFIG_VERSION, { maxTokens: 8192, license: "API (free tier)", sizeMB: 0, runtime: "api" }),
    local("bge-small-en-v1.5", "Xenova/bge-small-en-v1.5", 384, { pooling: "cls", q: "Represent this sentence for searching relevant passages: ", d: "", maxTokens: 512, license: "MIT", sizeMB: 34 }),
    local("bge-base-en-v1.5", "Xenova/bge-base-en-v1.5", 768, { pooling: "cls", q: "Represent this sentence for searching relevant passages: ", d: "", maxTokens: 512, license: "MIT", sizeMB: 110 }),
    local("e5-base-v2", "Xenova/e5-base-v2", 768, { pooling: "mean", q: "query: ", d: "passage: ", maxTokens: 512, license: "MIT", sizeMB: 110 }),
    local("nomic-embed-text-v1.5", "nomic-ai/nomic-embed-text-v1.5", 768, { pooling: "mean", q: "search_query: ", d: "search_document: ", maxTokens: 8192, license: "Apache-2.0", sizeMB: 137 }),
  ];
}
