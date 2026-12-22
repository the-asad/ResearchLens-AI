/**
 * Validate every Claimcheck gold evidence anchor against the locally cached paper text (no API):
 * at least one anchor phrase of each evidence item must occur (normalised) on one of its pages —
 * in pdf.js prose (eval/cache/extract) for prose items, or in the production rendering of a Docling
 * table (eval/cache/docling, tableToText) for table items. Also checks paper-derived `source` anchors.
 *   npx tsx scripts/claims/validate-claimcheck.mts
 */
import { readFileSync, existsSync } from "node:fs";
import { tableToText, type DocIntelResult } from "../../src/lib/rag/docintel";
import { Dataset } from "../../src/lib/claims/schema";
import { normEvidence } from "./corpus.mjs";

const ds = Dataset.parse(JSON.parse(readFileSync("eval/datasets/claimcheck-v1.json", "utf8")));
const prose = new Map<string, { text: string; page: number }[]>();
const tables = new Map<string, { text: string; page: number }[]>();
const load = (paper: string) => {
  if (!prose.has(paper)) {
    const ex = JSON.parse(readFileSync(`eval/cache/extract/${paper}.json`, "utf8")) as { blocks: { text: string; page: number; pageEnd?: number }[] };
    prose.set(paper, ex.blocks.map((b) => ({ text: normEvidence(b.text), page: b.page })));
    const dl = `eval/cache/docling/${paper}.json`;
    tables.set(paper, existsSync(dl) ? (JSON.parse(readFileSync(dl, "utf8")) as DocIntelResult).tables.map((t) => ({ text: normEvidence(tableToText(t)), page: t.page ?? -1 })) : []);
  }
};
const found = (paper: string, pages: number[], anchors: string[], modality: string) => {
  load(paper);
  const units = modality === "table" ? [...tables.get(paper)!, ...prose.get(paper)!] : prose.get(paper)!;
  return anchors.some((a) => units.some((u) => pages.includes(u.page) && u.text.includes(normEvidence(a))));
};

let bad = 0, checked = 0;
for (const c of ds.claims) {
  for (const a of c.atoms) for (const e of a.evidence) {
    checked++;
    if (!found(e.paper, e.pages, e.evidence, e.modality)) { bad++; console.log(`NO MATCH ${c.id}/${a.id} ${e.paper} p${e.pages} [${e.modality}] ${JSON.stringify(e.evidence)}`); }
  }
  if (c.source) {
    checked++;
    if (!found(c.source.paper, c.source.pages, c.source.evidence, "prose")) { bad++; console.log(`NO MATCH ${c.id} source ${c.source.paper} p${c.source.pages} ${JSON.stringify(c.source.evidence)}`); }
  }
}
console.log(bad ? `${bad}/${checked} evidence anchors unmatched` : `all ${checked} evidence anchors matched`);
process.exit(bad ? 1 : 0);
