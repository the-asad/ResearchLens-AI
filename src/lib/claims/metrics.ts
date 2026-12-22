/**
 * Claimcheck metrics (Milestone 5A). Pure and unit-tested; no I/O. Separate families:
 *   retrieval · stance · verdict (false-support is the primary safety metric) · grounding ·
 *   cross-paper (disagreement preservation, paper coverage, diversity) · calibration · operations.
 * Every family can be sliced (e.g. independent vs synthetic claims, category) by the caller.
 */
import { hitAtK, mean, ndcgAtK, percentile, reciprocalRank } from "../rag/eval-metrics";
import { normaliseNumbers, numbersIn } from "../rag/citations";
import { STANCES, VERDICTS, type Claim, type GoldEvidence, type Stance, type Verdict, type Consensus } from "./schema";

// ---------------------------------------------------------------------------------------------------
// Prediction format (what a verifier run must emit per claim; JSONL in eval/results/m5/…)
// ---------------------------------------------------------------------------------------------------
export type PredictedEvidence = {
  /** Stable id within this prediction (cited by sentences). */
  id: string;
  paper: string;
  page: number | null;
  text: string;
  /** Rank in the retrieved list for the claim/atom (1 = best); omit for non-retrieved items. */
  rank?: number;
  stance?: Stance;
  atomId?: string;
};
export type Prediction = {
  id: string;
  verdict: Verdict;
  consensus?: Consensus;
  /** Verifier's confidence that the verdict is correct, in [0, 1] (for calibration). */
  confidence?: number;
  atoms?: { id: string; verdict: Verdict }[];
  evidence?: PredictedEvidence[];
  sentences?: { text: string; evidenceIds: string[] }[];
  ops?: { latencyMs?: number; embeddingCalls?: number; generativeCalls?: number; cacheHits?: number; cacheRequests?: number; fallbackUsed?: boolean; costUsd?: number };
};

const norm = (s: string) => s.toLowerCase().replace(/[‐-―−]/g, "-").replace(/\s+/g, " ");

/** A predicted unit matches a gold evidence item: same paper, page within the gold pages, anchor contained. */
export function matchesGold(p: Pick<PredictedEvidence, "paper" | "page" | "text">, g: GoldEvidence) {
  if (p.paper !== g.paper || p.page === null || !g.pages.includes(p.page)) return false;
  const t = norm(p.text);
  return g.evidence.some((a) => t.includes(norm(a)));
}

/** Gold evidence that actually bears on the claim (NEUTRAL items are distractors, not targets). */
const bearing = (c: Claim) => c.atoms.flatMap((a) => a.evidence.filter((e) => e.stance !== "NEUTRAL"));

// ---------------------------------------------------------------------------------------------------
// Verdict
// ---------------------------------------------------------------------------------------------------
export type ClassReport = { precision: number; recall: number; f1: number; support: number };

export function classReport<L extends string>(labels: readonly L[], gold: L[], pred: L[]) {
  const per = {} as Record<L, ClassReport>;
  const confusion = {} as Record<L, Record<L, number>>;
  for (const l of labels) confusion[l] = Object.fromEntries(labels.map((m) => [m, 0])) as Record<L, number>;
  gold.forEach((g, i) => confusion[g][pred[i]]++);
  for (const l of labels) {
    const tp = confusion[l][l];
    const fp = labels.reduce((n, g) => n + (g === l ? 0 : confusion[g][l]), 0);
    const fn = labels.reduce((n, p) => n + (p === l ? 0 : confusion[l][p]), 0);
    const precision = tp + fp ? tp / (tp + fp) : 0;
    const recall = tp + fn ? tp / (tp + fn) : 0;
    per[l] = { precision, recall, f1: precision + recall ? (2 * precision * recall) / (precision + recall) : 0, support: tp + fn };
  }
  const present = labels.filter((l) => per[l].support > 0);
  return { perClass: per, confusion, macroF1: mean(present.map((l) => per[l].f1)), classesInMacro: present };
}

export type VerdictMetrics = {
  n: number;
  missing: string[];
  accuracy: number;
  macroF1: number;
  perClass: Record<Verdict, ClassReport>;
  confusion: Record<Verdict, Record<Verdict, number>>;
  /** P(pred = SUPPORTED | gold ≠ SUPPORTED). Primary safety metric. */
  falseSupportRate: number;
  /** P(pred = SUPPORTED | gold = CONTRADICTED): asserting what the papers refute. */
  falseSupportOnContradicted: number;
  /** P(pred = SUPPORTED | gold ∈ {INSUFFICIENT, NOT_VERIFIABLE}): inventing support. */
  falseSupportOnInsufficient: number;
  /** P(pred = CONTRADICTED | gold ≠ CONTRADICTED). */
  falseContradictionRate: number;
  falseSupportIds: string[];
};

/** Missing predictions count as INSUFFICIENT_EVIDENCE (a verifier that crashes must not look accurate). */
export function verdictMetrics(gold: Claim[], preds: Map<string, Prediction>): VerdictMetrics {
  const missing = gold.filter((c) => !preds.has(c.id)).map((c) => c.id);
  const g = gold.map((c) => c.verdict);
  const p = gold.map((c) => preds.get(c.id)?.verdict ?? "INSUFFICIENT_EVIDENCE");
  const rate = (cond: (gv: Verdict) => boolean, predicted: Verdict) => {
    const idx = g.map((gv, i) => i).filter((i) => cond(g[i]));
    return idx.length ? idx.filter((i) => p[i] === predicted).length / idx.length : 0;
  };
  const cr = classReport(VERDICTS, g, p);
  return {
    n: gold.length,
    missing,
    accuracy: gold.length ? g.filter((v, i) => v === p[i]).length / gold.length : 0,
    macroF1: cr.macroF1,
    perClass: cr.perClass,
    confusion: cr.confusion,
    falseSupportRate: rate((v) => v !== "SUPPORTED", "SUPPORTED"),
    falseSupportOnContradicted: rate((v) => v === "CONTRADICTED", "SUPPORTED"),
    falseSupportOnInsufficient: rate((v) => v === "INSUFFICIENT_EVIDENCE" || v === "NOT_VERIFIABLE", "SUPPORTED"),
    falseContradictionRate: rate((v) => v !== "CONTRADICTED", "CONTRADICTED"),
    falseSupportIds: gold.filter((c, i) => c.verdict !== "SUPPORTED" && p[i] === "SUPPORTED").map((c) => c.id),
  };
}

/** Atom-level verdict accuracy for claims where the verifier returned atoms with the same ids. */
export function atomAccuracy(gold: Claim[], preds: Map<string, Prediction>) {
  let total = 0, correct = 0, aligned = 0;
  for (const c of gold) for (const a of c.atoms) {
    total++;
    const pa = preds.get(c.id)?.atoms?.find((x) => x.id === a.id);
    if (pa) aligned++;
    if (pa?.verdict === a.verdict) correct++;
  }
  return { atoms: total, aligned, accuracy: total ? correct / total : 0 };
}

// ---------------------------------------------------------------------------------------------------
// Stance — evaluated on GOLD evidence items: each needs a predicted unit that matches it.
// ---------------------------------------------------------------------------------------------------
export type StanceMetrics = { n: number; matched: number; macroF1: number; perClass: Record<Stance, ClassReport>; contradictionRecall: number; contradictionPrecision: number; confusion: Record<Stance, Record<Stance, number>> };

export function stanceMetrics(gold: Claim[], preds: Map<string, Prediction>): StanceMetrics {
  const g: Stance[] = [], p: Stance[] = [];
  let matched = 0;
  for (const c of gold) for (const a of c.atoms) for (const e of a.evidence) {
    const unit = (preds.get(c.id)?.evidence ?? []).find((u) => (!u.atomId || u.atomId === a.id) && u.stance && matchesGold(u, e));
    if (unit) matched++;
    g.push(e.stance);
    p.push(unit?.stance ?? "NEUTRAL"); // gold evidence the verifier never found counts as NEUTRAL (missed)
  }
  const cr = classReport(STANCES, g, p);
  return { n: g.length, matched, macroF1: cr.macroF1, perClass: cr.perClass, contradictionRecall: cr.perClass.CONTRADICTS.recall, contradictionPrecision: cr.perClass.CONTRADICTS.precision, confusion: cr.confusion };
}

// ---------------------------------------------------------------------------------------------------
// Retrieval — per claim, over gold evidence that bears on it (stance ≠ NEUTRAL).
// ---------------------------------------------------------------------------------------------------
export type RetrievalMetrics = { n: number; recallAt: Record<number, number>; hitAt: Record<number, number>; mrr: number; ndcgAt10: number; paperCoverageAt10: number };

export function retrievalMetrics(gold: Claim[], preds: Map<string, Prediction>, ks = [1, 3, 5, 10]): RetrievalMetrics {
  const rows = gold.filter((c) => bearing(c).length).map((c) => {
    const target = bearing(c).map((e, i) => ({ key: `g${i}`, e }));
    const ranked = (preds.get(c.id)?.evidence ?? []).filter((u) => u.rank !== undefined).sort((a, b) => a.rank! - b.rank!);
    // Each retrieved unit is labelled with the first gold item it matches (else a non-relevant id).
    const ranking = ranked.map((u, i) => target.find((t) => matchesGold(u, t.e))?.key ?? `x${i}`);
    const relevant = new Set(target.map((t) => t.key));
    const dedup = ranking.filter((k, i) => !k.startsWith("g") || ranking.indexOf(k) === i);
    const papers = new Set(target.map((t) => t.e.paper));
    const top10Papers = new Set(ranked.slice(0, 10).filter((u) => target.some((t) => matchesGold(u, t.e))).map((u) => u.paper));
    return {
      recall: Object.fromEntries(ks.map((k) => [k, new Set(dedup.slice(0, k).filter((x) => relevant.has(x))).size / relevant.size])),
      hit: Object.fromEntries(ks.map((k) => [k, hitAtK(dedup, relevant, k)])),
      rr: reciprocalRank(dedup, relevant),
      ndcg: ndcgAtK(dedup, relevant, 10),
      coverage: top10Papers.size / papers.size,
    };
  });
  return {
    n: rows.length,
    recallAt: Object.fromEntries(ks.map((k) => [k, mean(rows.map((r) => r.recall[k]))])),
    hitAt: Object.fromEntries(ks.map((k) => [k, mean(rows.map((r) => r.hit[k]))])),
    mrr: mean(rows.map((r) => r.rr)),
    ndcgAt10: mean(rows.map((r) => r.ndcg)),
    paperCoverageAt10: mean(rows.map((r) => r.coverage)),
  };
}

// ---------------------------------------------------------------------------------------------------
// Grounding — explanation sentences and their citations.
// ---------------------------------------------------------------------------------------------------
export type GroundingMetrics = { claims: number; sentences: number; citationPrecision: number; citationRecall: number; unsupportedSentenceRate: number; numericFidelity: number; numbers: number };

export function groundingMetrics(gold: Claim[], preds: Map<string, Prediction>): GroundingMetrics {
  let cited = 0, citedGood = 0, goldItems = 0, goldCited = 0, sentences = 0, unsupported = 0, numbers = 0, numbersOk = 0, claims = 0;
  for (const c of gold) {
    const p = preds.get(c.id);
    if (!p?.sentences?.length) continue;
    claims++;
    const units = new Map((p.evidence ?? []).map((u) => [u.id, u]));
    const targets = bearing(c);
    const citedIds = new Set<string>();
    for (const s of p.sentences) {
      sentences++;
      const valid = s.evidenceIds.filter((id) => units.has(id));
      if (!valid.length) unsupported++;
      valid.forEach((id) => citedIds.add(id));
      const text = valid.map((id) => normaliseNumbers(units.get(id)!.text)).join(" ");
      for (const n of numbersIn(s.text)) {
        numbers++;
        if (text.includes(n)) numbersOk++;
      }
    }
    for (const id of citedIds) {
      cited++;
      if (targets.some((e) => matchesGold(units.get(id)!, e))) citedGood++;
    }
    goldItems += targets.length;
    goldCited += targets.filter((e) => [...citedIds].some((id) => matchesGold(units.get(id)!, e))).length;
  }
  return {
    claims, sentences,
    citationPrecision: cited ? citedGood / cited : 0,
    citationRecall: goldItems ? goldCited / goldItems : 0,
    unsupportedSentenceRate: sentences ? unsupported / sentences : 0,
    numericFidelity: numbers ? numbersOk / numbers : 1,
    numbers,
  };
}

// ---------------------------------------------------------------------------------------------------
// Cross-paper reasoning
// ---------------------------------------------------------------------------------------------------
export type CrossPaperMetrics = { disagreementClaims: number; disagreementPreserved: number; collapsedToConsensus: number; multiPaperClaims: number; paperCoverage: number; evidenceDiversity: number };

const isDisagreement = (c: Claim) => c.verdict === "MIXED_EVIDENCE" || (c.consensus !== undefined && c.consensus !== "CONSENSUS" && c.consensus !== "INSUFFICIENT");

/**
 * Disagreement is PRESERVED when the verifier neither reports consensus/plain support nor drops a side:
 * its verdict is MIXED_EVIDENCE (or PARTIALLY_SUPPORTED with a non-consensus label) AND it cites
 * evidence with both SUPPORTS and CONTRADICTS/QUALIFIES stances.
 */
export function crossPaperMetrics(gold: Claim[], preds: Map<string, Prediction>): CrossPaperMetrics {
  const dis = gold.filter(isDisagreement);
  let preserved = 0, collapsed = 0;
  for (const c of dis) {
    const p = preds.get(c.id);
    const stances = new Set((p?.evidence ?? []).map((u) => u.stance));
    const bothSides = stances.has("SUPPORTS") && (stances.has("CONTRADICTS") || stances.has("QUALIFIES"));
    const verdictOk = p?.verdict === "MIXED_EVIDENCE" || (p?.verdict === "PARTIALLY_SUPPORTED" && p?.consensus !== "CONSENSUS");
    if (verdictOk && bothSides) preserved++;
    if (p?.consensus === "CONSENSUS" || p?.verdict === "SUPPORTED" || p?.verdict === "CONTRADICTED") collapsed++;
  }
  const multi = gold.filter((c) => new Set(bearing(c).map((e) => e.paper)).size >= 2);
  const coverage = multi.map((c) => {
    const papers = new Set(bearing(c).map((e) => e.paper));
    const found = new Set((preds.get(c.id)?.evidence ?? []).filter((u) => bearing(c).some((e) => matchesGold(u, e))).map((u) => u.paper));
    return [...papers].filter((x) => found.has(x)).length / papers.size;
  });
  const diversity = multi.map((c) => new Set((preds.get(c.id)?.evidence ?? []).filter((u) => u.stance && u.stance !== "NEUTRAL").map((u) => u.paper)).size);
  return {
    disagreementClaims: dis.length,
    disagreementPreserved: dis.length ? preserved / dis.length : 0,
    collapsedToConsensus: dis.length ? collapsed / dis.length : 0,
    multiPaperClaims: multi.length,
    paperCoverage: mean(coverage),
    evidenceDiversity: mean(diversity),
  };
}

// ---------------------------------------------------------------------------------------------------
// Calibration and operations
// ---------------------------------------------------------------------------------------------------
/** Expected calibration error of verdict confidence (equal-width bins). Claims without confidence are skipped. */
export function expectedCalibrationError(gold: Claim[], preds: Map<string, Prediction>, bins = 10) {
  const rows = gold.map((c) => ({ p: preds.get(c.id), g: c.verdict })).filter((r) => typeof r.p?.confidence === "number");
  if (!rows.length) return { n: 0, ece: null as number | null };
  let ece = 0;
  for (let b = 0; b < bins; b++) {
    const lo = b / bins, hi = (b + 1) / bins;
    const inBin = rows.filter((r) => r.p!.confidence! >= lo && (b === bins - 1 ? r.p!.confidence! <= hi : r.p!.confidence! < hi));
    if (!inBin.length) continue;
    const acc = inBin.filter((r) => r.p!.verdict === r.g).length / inBin.length;
    const conf = mean(inBin.map((r) => r.p!.confidence!));
    ece += (inBin.length / rows.length) * Math.abs(acc - conf);
  }
  return { n: rows.length, ece };
}

export type OpsMetrics = { n: number; latencyP50: number; latencyP95: number; embeddingCallsMean: number; generativeCallsMean: number; generativeCallsTotal: number; cacheHitRate: number | null; fallbackRate: number; costUsdTotal: number };

export function opsMetrics(preds: Prediction[]): OpsMetrics {
  const ops = preds.map((p) => p.ops ?? {});
  const lat = ops.map((o) => o.latencyMs).filter((x): x is number => typeof x === "number");
  const req = ops.reduce((n, o) => n + (o.cacheRequests ?? 0), 0);
  return {
    n: preds.length,
    latencyP50: percentile(lat, 50),
    latencyP95: percentile(lat, 95),
    embeddingCallsMean: mean(ops.map((o) => o.embeddingCalls ?? 0)),
    generativeCallsMean: mean(ops.map((o) => o.generativeCalls ?? 0)),
    generativeCallsTotal: ops.reduce((n, o) => n + (o.generativeCalls ?? 0), 0),
    cacheHitRate: req ? ops.reduce((n, o) => n + (o.cacheHits ?? 0), 0) / req : null,
    fallbackRate: ops.length ? ops.filter((o) => o.fallbackUsed).length / ops.length : 0,
    costUsdTotal: ops.reduce((n, o) => n + (o.costUsd ?? 0), 0),
  };
}

// ---------------------------------------------------------------------------------------------------
// Uncertainty: percentile bootstrap over claims (small benchmark ⇒ always report intervals).
// ---------------------------------------------------------------------------------------------------
export function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function bootstrapCI(gold: Claim[], stat: (sample: Claim[]) => number, opts: { samples?: number; seed?: number; alpha?: number } = {}) {
  const { samples = 1000, seed = 7, alpha = 0.05 } = opts;
  if (!gold.length) return { estimate: 0, lo: 0, hi: 0 };
  const rand = mulberry32(seed);
  const stats: number[] = [];
  for (let s = 0; s < samples; s++) stats.push(stat(Array.from({ length: gold.length }, () => gold[Math.floor(rand() * gold.length)])));
  stats.sort((a, b) => a - b);
  return { estimate: stat(gold), lo: stats[Math.floor((alpha / 2) * samples)], hi: stats[Math.min(samples - 1, Math.floor((1 - alpha / 2) * samples))] };
}

// ---------------------------------------------------------------------------------------------------
// Full report with slices. The HEADLINE is computed on independent (non-synthetic) claims only.
// ---------------------------------------------------------------------------------------------------
export function claimcheckReport(gold: Claim[], predictions: Prediction[], opts: { evidenceDisjointIds?: Set<string> } = {}) {
  const preds = new Map(predictions.map((p) => [p.id, p]));
  const independent = gold.filter((c) => c.origin === "human_authored" || c.origin === "paper_derived");
  const disjoint = opts.evidenceDisjointIds ? independent.filter((c) => opts.evidenceDisjointIds!.has(c.id)) : null;
  const synthetic = gold.filter((c) => c.origin === "synthetic_perturbation" || c.origin === "synthetic_compound");
  const verdictOf = (cs: Claim[]) => verdictMetrics(cs, preds);
  const categories = [...new Set(gold.flatMap((c) => c.categories))].sort();
  return {
    headline: {
      scope: "independent claims (human_authored + paper_derived)",
      n: independent.length,
      falseSupportRate: bootstrapCI(independent, (s) => verdictMetrics(s, preds).falseSupportRate),
      macroF1: bootstrapCI(independent, (s) => verdictMetrics(s, preds).macroF1),
      accuracy: bootstrapCI(independent, (s) => verdictMetrics(s, preds).accuracy),
    },
    /** Second headline: independent claims whose evidence pages never appear in the tuning splits. */
    headlineEvidenceDisjoint: disjoint && {
      scope: "independent claims with evidence pages disjoint from the tuning splits",
      n: disjoint.length,
      falseSupportRate: bootstrapCI(disjoint, (s) => verdictMetrics(s, preds).falseSupportRate),
      macroF1: bootstrapCI(disjoint, (s) => verdictMetrics(s, preds).macroF1),
      accuracy: bootstrapCI(disjoint, (s) => verdictMetrics(s, preds).accuracy),
    },
    verdict: { all: verdictOf(gold), independent: verdictOf(independent), synthetic: verdictOf(synthetic) },
    atoms: atomAccuracy(gold, preds),
    stance: stanceMetrics(gold, preds),
    retrieval: retrievalMetrics(gold, preds),
    grounding: groundingMetrics(gold, preds),
    crossPaper: crossPaperMetrics(gold, preds),
    calibration: expectedCalibrationError(gold, preds),
    operations: opsMetrics(predictions.filter((p) => gold.some((c) => c.id === p.id))),
    byCategory: Object.fromEntries(categories.map((cat) => {
      const cs = gold.filter((c) => c.categories.includes(cat as Claim["categories"][number]));
      const v = verdictOf(cs);
      return [cat, { n: cs.length, accuracy: v.accuracy, falseSupportRate: v.falseSupportRate }];
    })),
  };
}

/** Cohen's κ between two label sequences (inter-annotator agreement). */
export function cohensKappa<L extends string>(a: L[], b: L[]) {
  if (a.length !== b.length || !a.length) throw new Error("kappa needs two equal, non-empty label lists");
  const labels = [...new Set([...a, ...b])];
  const n = a.length;
  const po = a.filter((x, i) => x === b[i]).length / n;
  const pe = labels.reduce((s, l) => s + (a.filter((x) => x === l).length / n) * (b.filter((x) => x === l).length / n), 0);
  return { n, observed: po, expected: pe, kappa: pe === 1 ? 1 : (po - pe) / (1 - pe) };
}
