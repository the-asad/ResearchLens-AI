/**
 * Retrieved evidence → stance (Milestone 5D), kept SEPARATE from the gold-evidence stance metric.
 * TRAIN + DEV only. No API: retrieval uses the local bge-base-en-v1.5 embedder over the section_v1 chunks
 * (document vectors already cached in eval/cache/embstore); production uses Gemini embeddings, so these
 * numbers are a conservative stand-in for retrieval quality, not the production figure. Prose chunks only
 * (Docling tables are not in this local index).
 *
 * Per atom: top-K chunks within the claim's scope → stance per chunk → atom-level stance (the matrix rule
 * without thresholds: support + contradiction = MIXED) → compared with the stance implied by the gold atom
 * verdict. Each error is attributed to retrieval (no gold evidence in the top K) or to the classifier.
 *   npx tsx scripts/claims/stance/retrieved-eval.mts [--k 5]
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { env } from "@huggingface/transformers";
import { loadClaimcheck } from "../load.mjs";
import { units, titles } from "../../lab/m4-core.mjs";
import { embedders } from "../../lab/embedders.mjs";
import { embeddingText } from "../../../src/lib/rag/chunker";
import { lexicalClassifier, rulesClassifier } from "../../../src/lib/claims/stance-classifiers";
import { assessStances, type StanceClassifier } from "../../../src/lib/claims/stance";
import { STATED_PRECISION } from "../../../src/lib/claims/numeric";
import { buildAtom } from "../../../src/lib/claims/decomposition";
import { normEvidence } from "../corpus.mjs";
import type { EvidenceUnit, Stance, Verdict } from "../../../src/lib/claims/model";

env.allowRemoteModels = false;
const { values } = parseArgs({ options: { k: { type: "string", default: "5" } } });
const K = Number(values.k);

const e = embedders().find((x) => x.id === "bge-base-en-v1.5")!;
const all = units("section_v1");
const chunkVec = await e.embed(all.map((u) => embeddingText(titles.get(u.paper) ?? null, u)), "document");
const claims = loadClaimcheck(["train", "dev"]);
const atoms = claims.flatMap((c) => c.atoms.map((a) => ({ c, a })));
const qVec = await e.embed(atoms.map(({ a }) => a.text), "query");
const dot = (x: number[], y: number[]) => x.reduce((s, v, i) => s + v * y[i], 0);
const n = (s: string) => normEvidence(s);

type Expect = Stance | "MIXED";
const expected = (v: Verdict): Expect => ({ SUPPORTED: "SUPPORTS", CONTRADICTED: "CONTRADICTS", PARTIALLY_SUPPORTED: "QUALIFIES", MIXED_EVIDENCE: "MIXED", INSUFFICIENT_EVIDENCE: "NEUTRAL", NOT_VERIFIABLE: "NEUTRAL" } as const)[v];
/** Atom-level stance from passage stances: support + contradiction → MIXED (the matrix keeps both). */
const atomStance = (ss: { stance: Stance; confidence: number }[]): Expect => {
  const s = ss.some((x) => x.stance === "SUPPORTS"), c = ss.some((x) => x.stance === "CONTRADICTS"), q = ss.some((x) => x.stance === "QUALIFIES");
  return s && c ? "MIXED" : c ? "CONTRADICTS" : q ? "QUALIFIES" : s ? "SUPPORTS" : "NEUTRAL";
};
const unit = (u: (typeof all)[number], i: number): EvidenceUnit => ({ id: `${u.paper}:${i}`, chunkId: `${u.paper}:${i}`, documentId: u.paper, documentTitle: titles.get(u.paper) ?? u.paper, pageStart: u.pageStart, pageEnd: u.pageEnd, section: null, modality: "prose", text: u.content, derivation: "pdf_text", confidence: null, retrieval: { rank: i + 1, score: null, method: "dense" }, sourceRole: "unknown", documentKind: "paper" });

type Row = { claimId: string; atomId: string; split: string; want: Expect; pred: Expect; correct: boolean; goldEvidenceInTopK: boolean | null; error: string | null };
async function evaluate(clf: StanceClassifier) {
  const rows: Row[] = [];
  for (const [i, { c, a }] of atoms.entries()) {
    const scope = c.scope === "corpus" ? null : new Set(c.scope);
    const ranked = all.map((u, j) => ({ u, j, s: dot(qVec[i], chunkVec[j]) })).filter((x) => !scope || scope.has(x.u.paper)).sort((x, y) => y.s - x.s).slice(0, K);
    const bearing = a.evidence.filter((g) => g.stance !== "NEUTRAL");
    const hit = ranked.some(({ u }) => bearing.some((g) => g.paper === u.paper && g.pages.some((p) => p >= u.pageStart && p <= u.pageEnd) && g.evidence.some((x) => n(u.content).includes(n(x)))));
    const atom = buildAtom({ id: c.id, text: a.text, projectId: "lab", documentIds: null }, 0, { proposition: a.text, spans: [[0, a.text.length]], verbatim: true }, { id: "gold-atom", version: "1" });
    const { assessments } = await assessStances(clf, ranked.map(({ u, j }) => ({ atom, evidence: unit(u, j) })));
    const pred = atomStance(assessments);
    const want = expected(a.verdict);
    const correct = pred === want;
    rows.push({ claimId: c.id, atomId: a.id, split: c.split, want, pred, correct, goldEvidenceInTopK: bearing.length ? hit : null, error: correct ? null : !bearing.length ? "no-gold-evidence(insufficient)" : !hit ? "retrieval" : "classifier" });
  }
  const by = (split: string) => rows.filter((r) => r.split === split);
  const summary = (rs: typeof rows) => ({
    atoms: rs.length,
    atomStanceAccuracy: +(rs.filter((r) => r.correct).length / rs.length).toFixed(3),
    recallAtK: +(rs.filter((r) => r.goldEvidenceInTopK).length / Math.max(1, rs.filter((r) => r.goldEvidenceInTopK !== null).length)).toFixed(3),
    errors: rs.filter((r) => r.error).reduce<Record<string, number>>((m, r) => ((m[r.error!] = (m[r.error!] ?? 0) + 1), m), {}),
  });
  return { train: summary(by("train")), dev: summary(by("dev")), rows };
}

const out: Record<string, unknown> = { retrieval: `local bge-base-en-v1.5, section_v1 prose chunks, top-${K} within claim scope (production uses Gemini; stand-in)`, splits: "train+dev (test never loaded)" };
// Lexical threshold = the value fitted on TRAIN in stance-baselines (provisional).
const LEXICAL_T = (JSON.parse(readFileSync("eval/results/m5/stance-baselines-train+dev.json", "utf8")).results["lexical-overlap"]?.provisional?.thresholdFittedOnTrain as number) ?? 0.65;
for (const clf of [rulesClassifier({ policy: STATED_PRECISION, minAnchorCoverage: 0.5 }), lexicalClassifier(LEXICAL_T)]) {
  const r = await evaluate(clf);
  out[`${clf.id}@${clf.version}`] = r;
  console.log(clf.id, JSON.stringify({ train: r.train, dev: r.dev }));
}
mkdirSync("eval/results/m5", { recursive: true });
writeFileSync(`eval/results/m5/stance-retrieved-k${K}-train+dev.json`, JSON.stringify(out, null, 1) + "\n");
