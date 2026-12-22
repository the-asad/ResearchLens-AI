/**
 * Verify Claim — product layer (Milestone 5E). Pure functions only (no I/O): a conservative
 * NOT_VERIFIABLE pre-check, the mapping from the engine result to a user-facing view (verdict incl.
 * UNAVAILABLE, deterministic cited explanation, evidence grouped by paper, evidence matrix, "why this
 * verdict" diagnostics) and an audit-only numeric cross-check.
 *
 * Safety invariants (tested):
 *  - provider failure, missing evidence or a failed classifier never yields SUPPORTED;
 *  - every sentence of the explanation is generated from the evidence matrix (no LLM prose) and cites
 *    the passages it rests on;
 *  - confidence values are classifier scores under PROVISIONAL thresholds — never shown as a
 *    probability that the claim is true.
 */
import { analyzeClaim } from "./taxonomy";
import { buildEvidenceMatrix, paperPositionLabel, type PaperPositionLabel } from "./matrix";
import type { AtomicClaim, ClaimVerificationResult, EvidenceAssessment, Stance, Verdict } from "./model";
import type { StanceClassifier } from "./stance";

export type ProductVerdict = Verdict | "UNAVAILABLE";

// ---------------------------------------------------------------------------------------------------
// NOT_VERIFIABLE pre-check (conservative: opinions / recommendations only; anything measurable passes)
// ---------------------------------------------------------------------------------------------------
const NORMATIVE = [
  /\b(should|ought to|must not|should not|shouldn't)\b/i,
  /\b(in my (opinion|view)|i (think|believe|feel)|we (think|believe))\b/i,
  /\b(recommend(ed)?|is (overrated|underrated|elegant|beautiful|ugly|boring|exciting))\b/i,
  /\bis (the )?(best|worst|most (important|elegant|beautiful|promising))( \w+)? (idea|approach|architecture|model|paper|choice|way|method)\b(?! (on|for|in) )/i,
];

/** Returns the matched cue when the claim is an opinion / recommendation that papers cannot confirm. */
export function normativePrecheck(text: string): string | null {
  // A stated quantity or comparison target makes the claim checkable — never pre-reject those.
  if (analyzeClaim(text).quantities.length) return null;
  for (const re of NORMATIVE) {
    const m = re.exec(text);
    if (m) return m[0];
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------
// Numeric cross-check (AUDIT ONLY — the tolerance policy is undecided, so it never changes a verdict)
// ---------------------------------------------------------------------------------------------------
/**
 * `conflict` = the rules and the stance classifier take OPPOSITE decisive positions on the same passage
 * (one supports, the other contradicts). Only conflicts are surfaced to the user; a rules decision on a
 * passage the classifier left undecided is informational (rules often bind a number to the wrong
 * referent — measured in M5D), shown only in "Why this verdict?".
 */
export type NumericCheck = { evidenceId: string; atomId: string; classifier: Stance; rules: Stance; agrees: boolean; conflict: boolean };

export async function numericCrossCheck(atoms: AtomicClaim[], assessments: EvidenceAssessment[], rules: StanceClassifier): Promise<NumericCheck[]> {
  const numericAtoms = new Map(atoms.filter((a) => a.attributes.includes("NUMERIC")).map((a) => [a.id, a]));
  const pairs = assessments.filter((a) => numericAtoms.has(a.atomId));
  if (!pairs.length) return [];
  const out = await rules.classify(pairs.map((a) => ({ atom: numericAtoms.get(a.atomId)!, evidence: a.evidence })));
  return pairs
    .map((a, i) => ({ evidenceId: a.evidence.id, atomId: a.atomId, classifier: a.stance, rules: out[i]?.stance ?? "NEUTRAL" }))
    // Rules abstain (NEUTRAL) most of the time; only a decisive rules result is a check.
    .filter((c) => c.rules !== "NEUTRAL")
    .map((c) => ({ ...c, agrees: c.rules === c.classifier, conflict: c.classifier !== "NEUTRAL" && c.rules !== c.classifier }));
}

// ---------------------------------------------------------------------------------------------------
// View model (serialisable; sent to the browser — no prompts, no secrets, no vectors)
// ---------------------------------------------------------------------------------------------------
export type EvidenceView = {
  ref: string; // E1, E2… (display id)
  chunkId: string;
  documentId: string;
  documentTitle: string;
  pageStart: number | null;
  pageEnd: number | null;
  section: string | null;
  modality: string;
  text: string;
  stance: Stance;
  quote?: string;
  score: number;
  atomId: string;
  numbers: string[];
};

export type PaperView = { documentId: string; title: string; positions: { atomId: string; position: PaperPositionLabel }[]; evidence: EvidenceView[] };

export type VerifyClaimView = {
  claim: string;
  verdict: ProductVerdict;
  status: ClaimVerificationResult["status"] | "not_verifiable";
  headline: string;
  strength: string;
  explanation: { text: string; refs: string[] }[];
  atoms: { id: string; text: string; verdict: Verdict; rule: string; reasons: string[] }[];
  papers: PaperView[];
  matrix: { atomId: string; documentId: string; paper: string; position: PaperPositionLabel; refs: string[]; pages: string }[];
  numericChecks: (NumericCheck & { ref: string })[];
  why: {
    decomposition: string;
    atoms: { atomId: string; retrievalMode: string; candidates: number; kept: number; duplicatesRemoved: number; embeddingCalls: number; embeddingCacheHits: number; denseStatus?: string; rerank: string; degraded: number; contractViolations: number; retrievalTimings: Record<string, number> }[];
    reranker: string;
    stanceModel: string;
    providers: string[];
    fallbackAssessments: number;
    provenanceRejected: number;
    timings: Record<string, number>;
    warnings: string[];
    config: ClaimVerificationResult["config"];
  };
};

const VERDICT_HEADLINE: Record<ProductVerdict, string> = {
  SUPPORTED: "Supported by the papers in scope",
  CONTRADICTED: "Contradicted by the papers in scope",
  PARTIALLY_SUPPORTED: "Only partly supported",
  MIXED_EVIDENCE: "The papers disagree",
  INSUFFICIENT_EVIDENCE: "Not enough evidence in the papers in scope",
  NOT_VERIFIABLE: "Not a verifiable statement",
  UNAVAILABLE: "Could not be verified right now",
};

const pages = (a: number | null, b: number | null) => (a == null ? "—" : a === b || b == null ? `p. ${a}` : `pp. ${a}–${b}`);

export function notVerifiableView(claim: string, cue: string): VerifyClaimView {
  return {
    claim, verdict: "NOT_VERIFIABLE", status: "not_verifiable", headline: VERDICT_HEADLINE.NOT_VERIFIABLE,
    strength: "No evidence was searched.",
    explanation: [{ text: `This reads as an opinion or recommendation ("${cue}"), which a paper cannot confirm or refute. Rephrase it as a factual statement to verify it.`, refs: [] }],
    atoms: [], papers: [], matrix: [], numericChecks: [],
    why: { decomposition: "not run (pre-check)", atoms: [], reranker: "off", stanceModel: "not run", providers: [], fallbackAssessments: 0, provenanceRejected: 0, timings: {}, warnings: [], config: { verdictConfigVersion: "—", stanceClassifier: "—", decomposer: "—", tolerancePolicy: "—" } },
  };
}

export function buildView(result: ClaimVerificationResult, numericChecks: NumericCheck[] = [], minConfidence = 0.5): VerifyClaimView {
  const assessments = result.assessments ?? [];
  const atoms = result.decomposition.status === "ok" ? result.decomposition.atoms : result.decomposition.status === "unsafe" ? [result.decomposition.fallback] : [];
  const atomText = new Map(atoms.map((a) => [a.id, a.proposition]));

  // Stable display refs per evidence passage (one passage may be assessed for several atoms).
  const refOf = new Map<string, string>();
  for (const a of assessments) if (!refOf.has(a.evidence.id)) refOf.set(a.evidence.id, `E${refOf.size + 1}`);
  const ev = (a: EvidenceAssessment): EvidenceView => ({
    ref: refOf.get(a.evidence.id)!, chunkId: a.evidence.chunkId, documentId: a.evidence.documentId, documentTitle: a.evidence.documentTitle,
    pageStart: a.evidence.pageStart, pageEnd: a.evidence.pageEnd, section: a.evidence.section, modality: a.evidence.modality,
    text: a.evidence.text.slice(0, 1600), stance: a.stance, ...(a.quote ? { quote: a.quote } : {}), score: Math.round(a.confidence * 100) / 100, atomId: a.atomId,
    numbers: analyzeClaim(a.quote ?? "").quantities.map((q) => q.text).slice(0, 6),
  });

  const verified = result.status === "verified" || (result.status === "decomposition_unsafe" && result.verdict !== undefined);
  const verdict: ProductVerdict = verified && result.verdict ? result.verdict : "UNAVAILABLE";

  const matrix = verified ? buildEvidenceMatrix(atoms.map((a) => a.id), assessments) : [];
  const papersById = new Map<string, PaperView>();
  for (const row of matrix) {
    for (const p of row.papers) {
      const view = papersById.get(p.documentId) ?? { documentId: p.documentId, title: p.documentTitle, positions: [], evidence: [] };
      view.positions.push({ atomId: row.atomId, position: paperPositionLabel(p, minConfidence) });
      // Bearing evidence first (supports / contradicts / qualifies), neutral passages after.
      view.evidence.push(...p.assessments.map(ev).sort((x, y) => Number(x.stance === "NEUTRAL") - Number(y.stance === "NEUTRAL") || y.score - x.score));
      papersById.set(p.documentId, view);
    }
  }
  // Papers that take a position first; then by title — never by passage count (one paper = one position).
  const papers = [...papersById.values()].sort((a, b) => Number(a.positions.every((p) => p.position === "NO_POSITION")) - Number(b.positions.every((p) => p.position === "NO_POSITION")) || a.title.localeCompare(b.title));

  const matrixRows = matrix.flatMap((row) => row.papers.map((p) => {
    const bearing = p.assessments.filter((a) => a.stance !== "NEUTRAL" && a.confidence >= minConfidence);
    return {
      atomId: row.atomId, documentId: p.documentId, paper: p.documentTitle, position: paperPositionLabel(p, minConfidence),
      refs: [...new Set(bearing.map((a) => refOf.get(a.evidence.id)!))],
      pages: [...new Set(bearing.map((a) => pages(a.evidence.pageStart, a.evidence.pageEnd)))].join(", ") || "—",
    };
  }));

  const title = new Map(papers.map((p) => [p.documentId, p.title]));
  const refsFor = (atomId: string, docs: string[], stance: Stance) =>
    [...new Set(assessments.filter((a) => a.atomId === atomId && docs.includes(a.evidence.documentId) && a.stance === stance && a.confidence >= minConfidence).map((a) => refOf.get(a.evidence.id)!))];
  const names = (docs: string[]) => docs.map((d) => title.get(d) ?? "a paper").join("; ");

  const explanation: VerifyClaimView["explanation"] = [];
  if (!verified) {
    explanation.push({ text: unavailableReason(result), refs: [] });
  } else {
    for (const av of result.atomVerdicts) {
      const prefix = result.atomVerdicts.length > 1 ? `Part "${atomText.get(av.atomId)}": ` : "";
      const s = av.papers.supporting, x = av.papers.contradicting, q = av.papers.qualifying;
      if (s.length) explanation.push({ text: `${prefix}supported by ${names(s)}.`, refs: refsFor(av.atomId, s, "SUPPORTS") });
      if (x.length) explanation.push({ text: `${prefix}contradicted by ${names(x)}.`, refs: refsFor(av.atomId, x, "CONTRADICTS") });
      if (q.length) explanation.push({ text: `${prefix}${names(q)} support it only under a narrower condition or report both outcomes.`, refs: [...refsFor(av.atomId, q, "QUALIFIES"), ...refsFor(av.atomId, q, "SUPPORTS"), ...refsFor(av.atomId, q, "CONTRADICTS")] });
      if (!s.length && !x.length && !q.length) explanation.push({ text: `${prefix}no passage in the papers in scope establishes or refutes this${av.reasons.includes("secondary_source_only") ? " (only a paper restating another paper's result)" : ""}.`, refs: [] });
      if (av.rule.startsWith("R5")) explanation.push({ text: `${prefix}the papers state the effect but do not show it with a controlled comparison, so the causal part is only partly supported.`, refs: [] });
    }
    if (result.status === "decomposition_unsafe") explanation.push({ text: "The claim could not be split safely, so it was checked as a whole.", refs: [] });
  }

  const supportingPapers = new Set(result.atomVerdicts.flatMap((a) => a.papers.supporting));
  const contradictingPapers = new Set(result.atomVerdicts.flatMap((a) => a.papers.contradicting));
  const strength = !verified
    ? "No verdict: the evidence could not be fully assessed."
    : `${supportingPapers.size} paper(s) support, ${contradictingPapers.size} contradict, out of ${papers.length} paper(s) with retrieved passages. Thresholds are provisional; scores are classifier scores, not probabilities that the claim is true.`;

  const providers = [...new Set(assessments.filter((a) => a.meta?.provider).map((a) => `${a.meta!.provider}/${a.meta!.model}`))];
  return {
    claim: result.original.text,
    verdict,
    status: result.status,
    headline: VERDICT_HEADLINE[verdict],
    strength,
    explanation,
    atoms: atoms.length > 1 ? result.atomVerdicts.map((av) => ({ id: av.atomId, text: atomText.get(av.atomId) ?? "", verdict: av.verdict, rule: av.rule, reasons: av.reasons })) : [],
    papers,
    matrix: matrixRows,
    numericChecks: numericChecks.map((c) => ({ ...c, ref: refOf.get(c.evidenceId) ?? "?" })),
    why: {
      decomposition: result.decomposition.status === "ok" ? `${result.decomposition.atoms.length} atomic claim(s) (${result.decomposition.decomposer})` : `${result.decomposition.status} (${result.decomposition.decomposer})`,
      atoms: result.trace.atoms.map((t) => ({
        atomId: t.atomId, retrievalMode: t.retrieval?.mode ?? "—", candidates: t.retrieval?.candidates ?? 0, kept: t.retrieval?.kept ?? t.evidenceRetrieved,
        duplicatesRemoved: t.retrieval?.duplicatesRemoved ?? 0, embeddingCalls: t.retrieval?.embeddingCalls ?? 0, embeddingCacheHits: t.retrieval?.embeddingCacheHits ?? 0,
        denseStatus: t.retrieval?.denseStatus, rerank: t.rerank ?? "off", degraded: t.degraded ?? 0, contractViolations: t.contractViolations ?? 0,
        retrievalTimings: t.retrieval?.timings ?? {},
      })),
      reranker: result.config.reranker ?? "off",
      stanceModel: result.config.stanceClassifier,
      providers,
      fallbackAssessments: assessments.filter((a) => a.meta?.rule === "llm-fallback").length,
      provenanceRejected: result.trace.warnings.filter((w) => w.includes("missing provenance")).length,
      timings: result.trace.timings ?? {},
      warnings: result.trace.warnings,
      config: result.config,
    },
  };
}

function unavailableReason(r: ClaimVerificationResult): string {
  switch (r.status) {
    case "stance_unavailable":
      return "The evidence could not be assessed right now (the analysis service was unavailable), so no verdict is given. Nothing is claimed — please try again shortly.";
    case "no_scope":
      return "There are no processed papers in the selected scope.";
    case "decomposition_failed":
      return "The claim could not be analysed. Try a shorter, single statement.";
    default:
      return "The claim could not be verified safely.";
  }
}
