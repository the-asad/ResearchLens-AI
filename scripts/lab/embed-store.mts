/** File-backed durable embedding store for the evaluation lab (public corpus only). */
import { readFileSync, existsSync, mkdirSync, appendFileSync } from "node:fs";
import type { EmbeddingStore } from "../../src/lib/rag/embedding-cache";

const DIR = "eval/cache/embstore";
const loaded = new Map<string, Map<string, number[]>>();

function file(scope: string, model: string) {
  return `${DIR}/${scope.replace(/[^a-z0-9.-]/gi, "_")}__${model.replace(/[^a-z0-9.-]/gi, "_")}.jsonl`;
}
function load(f: string) {
  if (!loaded.has(f)) {
    const m = new Map<string, number[]>();
    if (existsSync(f)) for (const line of readFileSync(f, "utf8").split("\n")) if (line) { try { const [k, v] = JSON.parse(line); m.set(k, v); } catch { /* skip corrupt line */ } }
    loaded.set(f, m);
  }
  return loaded.get(f)!;
}

/** One file per (scope, model). Keys already encode provider/model/dims/task/modality/config/content. */
export function fileEmbeddingStore(model: string): EmbeddingStore & { count(scope: string): number } {
  mkdirSync(DIR, { recursive: true });
  return {
    async getMany(scope, keys) {
      const m = load(file(scope, model));
      return new Map(keys.filter((k) => m.has(k)).map((k) => [k, m.get(k)!]));
    },
    async putMany(scope, entries) {
      const f = file(scope, model);
      const m = load(f);
      let lines = "";
      for (const e of entries) if (!m.has(e.key)) { m.set(e.key, e.vector); lines += JSON.stringify([e.key, e.vector.map((x) => Math.round(x * 1e6) / 1e6)]) + "\n"; }
      if (lines) appendFileSync(f, lines);
    },
    count: (scope) => load(file(scope, model)).size,
  };
}
