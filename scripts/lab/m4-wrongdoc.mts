/**
 * Part M — failure analysis: for every question whose first relevant chunk is not at rank 1, classify
 * what outranks it. Writes eval/results/m4/wrong-document-analysis.md. Deterministic rules first;
 * the four cross-paper cases are additionally annotated by hand (marked "manual").
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dataset, units, isRelevant } from "./m4-core.mjs";

const r = JSON.parse(readFileSync("eval/results/m4/retrieval-13p.json", "utf8"));
const all = units("section_v1");
const byKey = new Map(all.map((u) => [u.key, u]));
const norm = (s: string) => s.toLowerCase().replace(/[‐-―−]/g, "-").replace(/\s+/g, " ");
const MANUAL: Record<string, string> = {
  F03: "sibling paper restates the target's facts (RoBERTa §2 summarises BERT's BooksCorpus + Wikipedia data)",
  P04: "sibling paper describes the target method (XLNet §2.4 'Incorporating ideas from Transformer-XL')",
  W03: "query names a different paper (asks which paper uses Transformer-XL ideas; Transformer-XL's own abstract/intro match the entity)",
  A02: "citation of the target with the same value (T5 §3.3.3: '15%, the value used in BERT')",
};
function classify(id: string, sid: string) {
  const q = dataset.questions.find((x) => x.id === id)!;
  const c = r.wrongDoc[sid].find((x: { id: string }) => x.id === id);
  const above = c.outrankedBy.map((s: string) => byKey.get(s.split(" ")[0])!);
  const wrong = above.filter((u: { paper: string }) => u.paper !== c.target);
  const sameEvidenceOtherPage = above.filter((u: { paper: string; content: string }) => u.paper === c.target && q.groups!.some((g) => g.evidence.some((e) => norm(u.content).includes(norm(e)))) && !q.groups!.some((g) => isRelevant(u as never, g)));
  const numericTable = above.filter((u: { content: string }) => (u.content.match(/\d+(\.\d+)?/g) ?? []).length > 25);
  let category: string;
  if (wrong.length) category = MANUAL[id] ? `cross-paper: ${MANUAL[id]}` : "cross-paper: other";
  else if (sameEvidenceOtherPage.length) category = "label strictness: an outranking chunk of the target paper contains the labelled evidence phrase on an unlabelled page";
  else if (numericTable.length) category = "within-paper: table/number-dense chunk of the same section outranks the prose answer";
  else category = "within-paper: related section of the same paper (background/intro/neighbouring subsection) outranks the answer chunk";
  return { id, type: c.type, target: c.target, firstRelevant: c.firstRelevant, category, question: c.question, top: c.outrankedBy[0].slice(0, 150) };
}
let md = "# Wrong-document / ranking failure analysis (Milestone 4)\n\nCorpus: 13 papers, section_v1 chunks, gemini-embedding-2. A case = the first labelled-relevant chunk is not at rank 1.\n";
const summary: Record<string, Record<string, number>> = {};
for (const sid of Object.keys(r.wrongDoc)) {
  const rows = r.wrongDoc[sid].map((c: { id: string }) => classify(c.id, sid));
  const counts: Record<string, number> = {};
  for (const x of rows) { const k = x.category.split(":")[0] + (x.category.startsWith("within") ? `: ${x.category.split(": ")[1].split(" ").slice(0, 3).join(" ")}…` : ""); counts[k] = (counts[k] ?? 0) + 1; }
  summary[sid] = counts;
  md += `\n## ${sid} — ${rows.length} cases\n\n| category | count |\n|---|---|\n${Object.entries(counts).map(([k, v]) => `| ${k} | ${v} |`).join("\n")}\n\n| id | type | target | first relevant | cause | top outranking chunk |\n|---|---|---|---|---|---|\n`;
  md += rows.map((x: ReturnType<typeof classify>) => `| ${x.id} | ${x.type} | ${x.target} | ${x.firstRelevant} | ${x.category} | ${x.top.replace(/\|/g, "/")} |`).join("\n") + "\n";
}
md += `
## Interpretation
- Cross-paper outranking is rare (see counts). The Milestone 3 "wrong-document share ≈ 0.33" on the BERT question set is mostly **filler**: single-fact questions have one or two relevant chunks, so ranks 2–5 are necessarily non-relevant and often come from sibling papers; that is context pollution *below* the answer, not the answer being outranked.
- The dominant failure is **within-paper ranking**: the right paper is found, but a related section of it (introduction, background, neighbouring subsection, results table) outranks the passage that states the answer. Document routing cannot fix this; it needs finer-grained matching (smaller children — parent-child) or a passage-level reranker.
- Some cases are **label strictness** (the outranking chunk contains the labelled phrase on a page the label did not list). Labels were NOT edited to fit the retriever; these cases are reported, not removed.
`;
writeFileSync("eval/results/m4/wrong-document-analysis.md", md);
console.log(JSON.stringify(summary, null, 1));
