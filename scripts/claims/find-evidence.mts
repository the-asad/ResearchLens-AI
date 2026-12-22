/**
 * Annotation helper (no API): search the locally cached paper text for an evidence anchor.
 *   npx tsx scripts/claims/find-evidence.mts "<regex>" [paper,paper|all] [window=160]
 * Searches pdf.js prose (eval/cache/extract) and Docling tables (eval/cache/docling, rendered exactly
 * like production table units). Prints paper, page, modality and a short window around each match.
 */
import { readFileSync, existsSync } from "node:fs";
import { tableToText, type DocIntelResult } from "../../src/lib/rag/docintel";
import { CORPUS_KEYS, normEvidence } from "./corpus.mjs";

const [pattern, papersArg = "all", windowArg = "160"] = process.argv.slice(2);
if (!pattern) throw new Error("usage: find-evidence.mts <regex> [papers|all] [window]");
const re = new RegExp(pattern, "gi");
const papers = papersArg === "all" ? CORPUS_KEYS : papersArg.split(",");
const w = Number(windowArg);
for (const paper of papers) {
  const ex = JSON.parse(readFileSync(`eval/cache/extract/${paper}.json`, "utf8")) as { blocks: { text: string; page: number }[] };
  for (const b of ex.blocks) for (const m of normEvidence(b.text).matchAll(re)) {
    const t = normEvidence(b.text);
    console.log(`${paper} p${b.page} prose: …${t.slice(Math.max(0, m.index! - w / 2), m.index! + m[0].length + w / 2)}…`);
  }
  const dl = `eval/cache/docling/${paper}.json`;
  if (!existsSync(dl)) continue;
  for (const t of (JSON.parse(readFileSync(dl, "utf8")) as DocIntelResult).tables) {
    const txt = normEvidence(tableToText(t));
    for (const m of txt.matchAll(re)) console.log(`${paper} p${t.page} table#${t.index + 1}: …${txt.slice(Math.max(0, m.index! - w / 2), m.index! + m[0].length + w / 2)}…`);
  }
}
