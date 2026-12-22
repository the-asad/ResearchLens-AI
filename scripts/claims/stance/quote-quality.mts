/**
 * Quote-quality analysis (Milestone 5E, no API): are "context-free" evidence quotes — no alphabetic word,
 * e.g. a run of table numbers like "512 2048 8 64" — less reliable than ordinary quotes? Uses the CACHED
 * M5D Groq responses on TRAIN + DEV (test never loaded). Decides whether a deterministic rule is justified.
 *   npx tsx scripts/claims/stance/quote-quality.mts
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { buildStanceInput, LLM_STANCE_PROMPT_VERSION, LLM_STANCE_TASK, LLM_STANCE_SCHEMA } from "../../../src/lib/claims/stance-classifiers";
import { quoteOccurs } from "../../../src/lib/claims/stance";
import { buildPairs } from "./pairs.mjs";
import { toInput } from "./eval.mjs";
void LLM_STANCE_SCHEMA;

const MODEL = "openai/gpt-oss-20b";
/** A quote is context-free when it has no word of ≥ 3 letters (only numbers, symbols, 1–2-letter tokens). */
export const contextFree = (q: string) => !/[A-Za-z]{3,}/.test(q);

const rows: { split: string; kind: string; gold: string; stance: string; quote: string; verified: boolean; contextFree: boolean; numericOnly: boolean }[] = [];
for (const split of ["train", "dev"] as const) {
  const pairs = buildPairs([split]).pairs;
  for (let i = 0; i < pairs.length; i += 8) {
    const batch = pairs.slice(i, i + 8);
    const input = buildStanceInput(batch.map(toInput));
    const key = createHash("sha256").update(JSON.stringify([LLM_STANCE_PROMPT_VERSION, MODEL, LLM_STANCE_TASK, input])).digest("hex");
    const f = `eval/cache/stance-llm/${key}.json`;
    if (!existsSync(f)) continue;
    const res = (JSON.parse(readFileSync(f, "utf8")).json?.results ?? []) as { id: string; stance: string; quote: string }[];
    batch.forEach((p, j) => {
      const r = res.find((x) => x.id === `P${j + 1}`);
      if (!r || r.stance === "NEUTRAL" || !r.quote) return;
      rows.push({ split, kind: p.kind, gold: p.gold, stance: r.stance, quote: r.quote, verified: quoteOccurs(r.quote, p.unit.text), contextFree: contextFree(r.quote), numericOnly: /^[\d\s.,%×x+\-–=()|/]+$/.test(r.quote.trim()) });
    });
  }
}
const acc = (rs: typeof rows) => ({ n: rs.length, correct: rs.filter((r) => r.stance === r.gold).length, accuracy: rs.length ? +(rs.filter((r) => r.stance === r.gold).length / rs.length).toFixed(3) : null });
const out = {
  source: "cached M5D Groq responses, train+dev (test never loaded), decisive labels with a quote", apiCalls: 0,
  all: acc(rows),
  contextFreeQuotes: { ...acc(rows.filter((r) => r.contextFree)), examples: rows.filter((r) => r.contextFree).map((r) => ({ split: r.split, kind: r.kind, gold: r.gold, stance: r.stance, quote: r.quote.slice(0, 80), verified: r.verified })) },
  quotesWithWords: acc(rows.filter((r) => !r.contextFree)),
};
writeFileSync("eval/results/m5/quote-quality-train+dev.json", JSON.stringify(out, null, 1) + "\n");
console.log(JSON.stringify(out, null, 1));
