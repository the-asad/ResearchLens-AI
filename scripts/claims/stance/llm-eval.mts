/**
 * Baseline C — structured LLM stance classification (Milestone 5D). TRAIN + DEV gold pairs and
 * constructed negatives only; the test split is never loaded.
 *   npx tsx --conditions=react-server --env-file=.env.local scripts/claims/stance/llm-eval.mts [--max-calls 30] [--dry-run]
 *
 * Quota discipline: Groq only (Gemini's free generation quota is reserved for the product); batches of 8
 * pairs per call; every batch response is cached on disk (eval/cache/stance-llm/, git-ignored), so a
 * re-run costs zero calls; a hard cap on NEW provider calls; paced for Groq's tokens-per-minute limit.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { callGroq } from "../../../src/lib/ai/groq";
import { AiProviderError } from "../../../src/lib/ai/errors";
import { SYSTEM_POLICY } from "../../../src/lib/ai/prompts";
import { buildStanceInput, llmClassifier, LLM_STANCE_PROMPT_VERSION, type StructuredCompletion } from "../../../src/lib/claims/stance-classifiers";
import { buildPairs } from "./pairs.mjs";
import { predict, slices } from "./eval.mjs";

const { values } = parseArgs({ options: { "max-calls": { type: "string", default: "30" }, "dry-run": { type: "boolean", default: false } } });
const MAX_CALLS = Number(values["max-calls"]);
const MODEL = process.env.GROQ_MODEL ?? "openai/gpt-oss-20b";
const KEY = process.env.GROQ_API_KEY;
const CACHE = "eval/cache/stance-llm";
mkdirSync(CACHE, { recursive: true });

let newCalls = 0, cacheHits = 0, inputTokens = 0, outputTokens = 0;
const latencies: number[] = [];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const complete: StructuredCompletion = async ({ task, input, schemaName, schema }) => {
  const key = createHash("sha256").update(JSON.stringify([LLM_STANCE_PROMPT_VERSION, MODEL, task, input])).digest("hex");
  const file = `${CACHE}/${key}.json`;
  if (existsSync(file)) {
    cacheHits++;
    return JSON.parse(readFileSync(file, "utf8"));
  }
  if (values["dry-run"]) throw new Error("dry-run: provider call suppressed");
  if (newCalls >= MAX_CALLS) throw new Error(`call cap ${MAX_CALLS} reached`);
  if (!KEY) throw new Error("GROQ_API_KEY not set");
  for (let attempt = 0; attempt < 3; attempt++) {
    newCalls++;
    const t0 = performance.now();
    try {
      const out = await callGroq(KEY, { model: MODEL, system: `${SYSTEM_POLICY}\n\nTASK:\n${task}`, input, temperature: 0, maxOutputTokens: 1600, json: { schema, name: schemaName } });
      const latencyMs = performance.now() - t0;
      latencies.push(latencyMs);
      inputTokens += out.usage?.inputTokens ?? 0;
      outputTokens += out.usage?.outputTokens ?? 0;
      const result = { json: JSON.parse(out.text), meta: { provider: "groq", model: out.model, latencyMs, inputTokens: out.usage?.inputTokens, outputTokens: out.usage?.outputTokens } };
      writeFileSync(file, JSON.stringify(result));
      await sleep(45_000); // stay under the free tier's tokens-per-minute budget
      return result;
    } catch (e) {
      // A rejected request (4xx other than 429) will fail identically on retry: stop at once.
      if (e instanceof AiProviderError && e.kind === "invalid_request") throw new Error(`request rejected (${e.status}); aborting without retry`);
      const wait = e instanceof AiProviderError && e.retryAfterMs && e.retryAfterMs < 90_000 ? e.retryAfterMs + 1000 : 30_000;
      console.error(`provider error (${e instanceof AiProviderError ? `${e.kind} ${e.status ?? ""}` : (e as Error).name}); waiting ${wait} ms`);
      if (attempt === 2 || newCalls >= MAX_CALLS) throw e;
      await sleep(wait);
    }
  }
  throw new Error("unreachable");
};

const train = buildPairs(["train"]).pairs;
const dev = buildPairs(["dev"]).pairs;
// One batch per (split, kind) slice in a fixed order so the cache keys are stable across runs.
const clf = llmClassifier(complete, { batchSize: 8, id: `llm-groq` });
const batchesNeeded = Math.ceil(train.length / 8) + Math.ceil(dev.length / 8);
console.log(`pairs: train ${train.length}, dev ${dev.length}; ≈${batchesNeeded} batches if uncached; cap ${MAX_CALLS}; model ${MODEL}`);
console.log(`example prompt size: ~${Math.round(buildStanceInput([]).length)} chars + passages`);

async function batched(pairs: typeof train) {
  // predict() classifies one pair at a time; for the LLM we want true batches — classify all at once.
  const { assessStances } = await import("../../../src/lib/claims/stance");
  const { toInput } = await import("./eval.mjs");
  const { assessments, contractViolations } = await assessStances(clf, pairs.map(toInput));
  return { preds: pairs.map((p, i) => ({ pairId: p.pairId, gold: p.gold, pred: assessments[i].stance, confidence: assessments[i].confidence, rule: assessments[i].meta?.degraded ? "degraded" : "llm", latencyMs: assessments[i].meta?.latencyMs ?? 0, kind: p.kind, origin: p.origin, categories: p.categories, modality: p.unit.modality })), contractViolations };
}

// Smoke test first: ONE batch of 2 pairs must succeed before the full run spends anything else.
if (!values["dry-run"]) {
  const smoke = await batched(train.slice(0, 2));
  if (smoke.preds.every((p) => p.rule === "degraded")) {
    console.log(JSON.stringify({ aborted: "smoke test failed — no full run", newProviderCalls: newCalls }));
    process.exit(1);
  }
}
const t = await batched(train);
const d = await batched(dev);
void predict;
const out = {
  classifier: `${clf.id}@${clf.version}`, model: MODEL, splits: "train+dev (test never loaded)",
  usage: { newProviderCalls: newCalls, cachedBatches: cacheHits, inputTokens, outputTokens, batchLatencyP50: latencies.sort((a, b) => a - b)[Math.floor(latencies.length / 2)] ?? null },
  contractViolations: { train: t.contractViolations.length, dev: d.contractViolations.length, examples: [...t.contractViolations, ...d.contractViolations].slice(0, 10) },
  degradedPairs: { train: t.preds.filter((p) => p.rule === "degraded").length, dev: d.preds.filter((p) => p.rule === "degraded").length },
  train: slices(t.preds), dev: slices(d.preds),
  predictions: { train: t.preds.map(stripCategories), dev: d.preds.map(stripCategories) },
};
mkdirSync("eval/results/m5", { recursive: true });
writeFileSync("eval/results/m5/stance-llm-groq-train+dev.json", JSON.stringify(out, null, 1) + "\n");
const g = out.dev.goldOnly;
console.log(JSON.stringify({ usage: out.usage, contractViolations: out.contractViolations, degraded: out.degradedPairs, devGold: { macroF1: g.macroF1, ci: g.macroF1CI95, balAcc: g.balancedAccuracy, perClass: g.perClass, ece: g.ece, brier: g.brier }, devWithNegatives: out.dev.goldPlusConstructedNegatives?.macroF1, trainGold: out.train.goldOnly.macroF1 }, null, 1));

/** Results files keep ids, labels and timings only (categories are derivable from the dataset). */
function stripCategories<T extends { categories?: unknown }>(p: T) {
  const out: Partial<T> = { ...p };
  delete out.categories;
  return out;
}
