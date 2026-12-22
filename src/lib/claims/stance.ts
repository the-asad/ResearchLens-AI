/**
 * Model-agnostic stance classification contract (Milestone 5C). Rules, a local NLI model, a
 * cross-encoder, an LLM classifier or an ensemble all implement the same interface, so they can be
 * compared on the same train/dev items with the same metrics (src/lib/claims/metrics.ts) and swapped
 * without touching retrieval, the evidence matrix or the verdict engine.
 *
 * NO classifier is selected here. Model selection waits for the second annotation and the approved
 * external stance datasets (ADR 0014).
 */
import type { AtomicClaim, EvidenceAssessment, EvidenceUnit, Stance } from "./model";

export type StanceInput = { atom: AtomicClaim; evidence: EvidenceUnit };

export type StanceClassifier = {
  id: string;
  version: string;
  kind: "rules" | "nli" | "cross-encoder" | "llm" | "ensemble" | "baseline";
  /** Makes network calls (an API model). */
  usesNetwork: boolean;
  /** Calls a generative LLM (must be quota-accounted, cached, and is injection-exposed). */
  usesGenerativeModel: boolean;
  /** Batch interface: implementations may batch internally (NLI) or in one structured call (LLM). */
  classify(inputs: StanceInput[]): Promise<Omit<EvidenceAssessment, "atomId" | "evidence" | "classifier">[]>;
};

export const STANCES: readonly Stance[] = ["SUPPORTS", "CONTRADICTS", "QUALIFIES", "NEUTRAL"];

/**
 * A quote justifying a stance must come from the evidence text (anti-forgery check).
 * v2 (M5D): PDF text and model quotes differ in harmless ways, so both sides are normalised (case,
 * whitespace, line-break hyphenation "BooksCor- pus", spacing around punctuation), and a quote may be
 * split on "…" / "..." / "|" into at most 4 fragments — EACH fragment must occur verbatim, IN ORDER, and
 * be at least two words or contain a number. A quote that is not in the passage still fails.
 */
export const MAX_QUOTE_FRAGMENTS = 4;
const normQuote = (s: string) =>
  s.toLowerCase().normalize("NFKC").replace(/(\w)-\s+(\w)/g, "$1$2").replace(/\s*([|=(),;:])\s*/g, "$1").replace(/\s+/g, " ").trim();
export function quoteOccurs(quote: string, evidenceText: string) {
  const text = normQuote(evidenceText);
  const fragments = quote.split(/\s*(?:\.\.\.|…|\|)\s*/).map(normQuote).filter((f) => f.length > 0);
  if (!fragments.length || fragments.length > MAX_QUOTE_FRAGMENTS) return false;
  let from = 0;
  for (const [i, f] of fragments.entries()) {
    // A fragment is at least two words, or contains a number, or is a table cell ("header=value").
    if (f.split(" ").length < 2 && !/\d/.test(f) && !f.includes("=")) return false;
    const at = text.indexOf(f, from);
    if (at < 0) return false;
    // An elision may never hide a negation ("It does … use dropout" from "It does not use dropout").
    if (i > 0 && /\b(not|no|never|neither|nor|without|cannot)\b|n't\b/.test(text.slice(from, at))) return false;
    from = at + f.length;
  }
  return quote.trim().length >= 3;
}

/**
 * Run a classifier and enforce the contract on its output: one result per input, a known stance, a
 * confidence in [0, 1], and — when a quote is given — a quote that really occurs in the evidence. A
 * violating result is replaced by NEUTRAL with confidence 0 (and reported), never trusted. This is the
 * guard that makes an injectable LLM classifier unable to forge support.
 */
export async function assessStances(classifier: StanceClassifier, inputs: StanceInput[]): Promise<{ assessments: EvidenceAssessment[]; contractViolations: string[] }> {
  const tag = `${classifier.id}@${classifier.version}`;
  const raw = inputs.length ? await classifier.classify(inputs) : [];
  const violations: string[] = [];
  if (raw.length !== inputs.length) violations.push(`expected ${inputs.length} results, got ${raw.length}`);
  const assessments = inputs.map((input, i) => {
    const r = raw[i];
    const base = { atomId: input.atom.id, evidence: input.evidence, classifier: tag };
    if (!r || !STANCES.includes(r.stance) || !(r.confidence >= 0 && r.confidence <= 1)) {
      violations.push(`${input.evidence.id}: invalid result`);
      return { ...base, stance: "NEUTRAL" as const, confidence: 0 };
    }
    if (r.quote !== undefined && !quoteOccurs(r.quote, input.evidence.text)) {
      violations.push(`${input.evidence.id}: quote not found in evidence`);
      return { ...base, stance: "NEUTRAL" as const, confidence: 0 };
    }
    // Copy ONLY the fields a classifier may decide. Provenance (evidence, atomId, classifier tag) comes
    // from the trusted inputs, so a classifier — e.g. an LLM steered by text inside a paper — cannot
    // forge which document/page a stance refers to by returning extra keys.
    return {
      ...base,
      stance: r.stance,
      confidence: r.confidence,
      ...(typeof r.quote === "string" ? { quote: r.quote } : {}),
      ...(r.conditions && typeof r.conditions === "object" ? { conditions: pickConditions(r.conditions) } : {}),
      ...(r.causalSupport === "controlled" || r.causalSupport === "author_attributed" || r.causalSupport === "association" ? { causalSupport: r.causalSupport } : {}),
      ...(r.meta && typeof r.meta === "object" ? { meta: pickMeta(r.meta as Record<string, unknown>) } : {}),
    };
  });
  return { assessments, contractViolations: violations };
}

function pickMeta(m: Record<string, unknown>) {
  const out: NonNullable<EvidenceAssessment["meta"]> = {};
  for (const k of ["rule", "provider", "model"] as const) if (typeof m[k] === "string") out[k] = (m[k] as string).slice(0, 120);
  for (const k of ["latencyMs", "batchSize"] as const) if (typeof m[k] === "number" && Number.isFinite(m[k])) out[k] = m[k] as number;
  if (m.degraded === true) out.degraded = true;
  return out;
}

function pickConditions(c: Record<string, unknown>) {
  const out: { dataset?: string; metric?: string; setting?: string; model?: string } = {};
  for (const k of ["dataset", "metric", "setting", "model"] as const) if (typeof c[k] === "string") out[k] = (c[k] as string).slice(0, 200);
  return out;
}

/** Baseline: abstains on everything (NEUTRAL, confidence 0). The floor any real classifier must beat. */
export const abstainingClassifier: StanceClassifier = {
  id: "abstain", version: "1", kind: "baseline", usesNetwork: false, usesGenerativeModel: false,
  classify: async (inputs) => inputs.map(() => ({ stance: "NEUTRAL" as const, confidence: 0 })),
};

/**
 * Ensemble skeleton: combines member outputs by a pluggable rule. The combination rule is
 * deliberately NOT chosen here (e.g. "rules first, NLI when unsure, LLM only for disagreements" is the
 * design hypothesis from the M5 review; it must be measured on train/dev first).
 */
export function ensembleClassifier(
  id: string,
  members: StanceClassifier[],
  combine: (perMember: Omit<EvidenceAssessment, "atomId" | "evidence" | "classifier">[]) => Omit<EvidenceAssessment, "atomId" | "evidence" | "classifier">,
): StanceClassifier {
  return {
    id, version: members.map((m) => `${m.id}@${m.version}`).join("+"), kind: "ensemble",
    usesNetwork: members.some((m) => m.usesNetwork), usesGenerativeModel: members.some((m) => m.usesGenerativeModel),
    async classify(inputs) {
      const outs = await Promise.all(members.map((m) => m.classify(inputs)));
      return inputs.map((_, i) => combine(outs.map((o) => o[i])));
    },
  };
}
