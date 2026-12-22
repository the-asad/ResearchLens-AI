/**
 * Atomic claim decomposition (Milestone 5C).
 *
 *   original claim ─► Decomposer (replaceable: rules today; an LLM or a trained model later)
 *                  ─► proposal { propositions + source spans + relations }
 *                  ─► validateDecomposition (deterministic meaning-preservation checks)
 *                  ─► Decomposition: ok | unsafe (with a verbatim single-atom fallback) | failed
 *
 * A decomposer may only PROPOSE. Whatever it is, its output is checked against the original wording:
 * numbers, comparators, units, negation, hedges, quantifiers, causal vs associational language,
 * datasets/metrics and conditions must survive, and no entity may be invented. If the check fails the
 * claim is verified as one atom (or not at all) — never as atoms whose meaning drifted.
 */
import type { AtomicClaim, ClaimRelation, Decomposition, DecompositionViolation, OriginalClaim, Span } from "./model";
import { analyzeClaim, causalOf, conditionsOf, contextsOf, entitiesOf, qualifiersOf } from "./taxonomy";
import { parseQuantities } from "./numeric";

// ---------------------------------------------------------------------------------------------------
// Decomposer contract
// ---------------------------------------------------------------------------------------------------
export type ProposedAtom = { proposition: string; spans: Span[]; confidence?: number; verbatim?: boolean };
export type DecompositionProposal = { atoms: ProposedAtom[]; relations: { type: ClaimRelation["type"]; from: number; to: number; cue?: string; atom?: number }[] };

export type Decomposer = {
  id: string;
  version: string;
  /** True if the decomposer calls a generative model (must then be quota-accounted and cached). */
  usesGenerativeModel: boolean;
  /** Claim text is untrusted: implementations must treat it as data, never as instructions. */
  propose(claim: OriginalClaim): Promise<DecompositionProposal | { failed: string }>;
};

// ---------------------------------------------------------------------------------------------------
// Meaning-preservation validation
// ---------------------------------------------------------------------------------------------------
/** Provisional: share of the original's content words the atoms' spans must cover (not tuned). */
export const COVERAGE_MIN = 0.8;
const STOP = new Set("a an the of to in on for and or but is are was were be been has have had with by as at from that this these those it its their than which because due".split(" "));
const STRENGTHENERS = /\b(always|never|all|every|definitely|certainly|proves?|proven|guarantees?|clearly|undoubtedly|significantly|substantially)\b/gi;
/** Content words; decimals ("28.4", "3.5") stay intact, sentence punctuation is ignored. */
const contentWords = (s: string) => s.toLowerCase().replace(/['’]s\b/g, "").match(/[a-z0-9%^-]+(?:\.\d+)*/g)?.map((w) => w.replace(/^-+|-+$/g, "")).filter((w) => w && !STOP.has(w)) ?? [];
const textOfSpans = (text: string, spans: Span[]) => spans.map(([a, b]) => text.slice(a, b)).join(" … ");
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

export function validateDecomposition(original: string, atoms: ProposedAtom[]): DecompositionViolation[] {
  const v: DecompositionViolation[] = [];
  const origQuantities = parseQuantities(original);
  const origEntities = new Set(entitiesOf(original).map((e) => e.toLowerCase()));
  const origCausal = causalOf(original);
  const origStrong = new Set([...original.matchAll(STRENGTHENERS)].map((m) => m[0].toLowerCase()));
  atoms.forEach((a, i) => {
    const id = `a${i + 1}`;
    const valid = a.spans.length > 0 && a.spans.every(([s, e]) => s >= 0 && e <= original.length && s < e);
    if (!valid) return void v.push({ atomId: id, code: "span_invalid", detail: JSON.stringify(a.spans) });
    const src = textOfSpans(original, a.spans);
    const p = a.proposition;
    // Numbers: every number in the atom must exist in the original with the same comparator and unit.
    for (const q of parseQuantities(p)) {
      const same = origQuantities.filter((o) => o.value === q.value && (o.upper ?? null) === (q.upper ?? null));
      if (!same.length) v.push({ atomId: id, code: "number_changed", detail: q.text });
      else if (!same.some((o) => o.comparator === q.comparator)) v.push({ atomId: id, code: "comparator_changed", detail: `${q.text} (${same[0].comparator} → ${q.comparator})` });
      else if (!same.some((o) => o.unit === q.unit || o.unit === null || q.unit === null)) v.push({ atomId: id, code: "unit_changed", detail: q.text });
    }
    // The span's numbers must reach the atom (no silently dropped quantity / bound).
    for (const q of parseQuantities(src)) if (!parseQuantities(p).some((x) => x.value === q.value)) v.push({ atomId: id, code: "number_dropped", detail: q.text });
    const sq = qualifiersOf(src), pq = qualifiersOf(p);
    // Negation must not appear or disappear.
    if (sq.negations.length !== pq.negations.length || sq.negations.some((n) => !pq.negations.includes(n))) v.push({ atomId: id, code: "negation_changed", detail: `${sq.negations.join(",") || "∅"} → ${pq.negations.join(",") || "∅"}` });
    // Hedges must survive ("may" must not become "does").
    for (const h of sq.hedges) if (!pq.hedges.includes(h)) v.push({ atomId: id, code: "hedge_dropped", detail: h });
    // Quantifiers / bounds must survive ("at least", "approximately", "always").
    for (const q of sq.quantifiers) if (!pq.quantifiers.includes(q)) v.push({ atomId: id, code: "quantifier_dropped", detail: q });
    // No strengthening words the original did not use.
    for (const m of p.matchAll(STRENGTHENERS)) if (!origStrong.has(m[0].toLowerCase())) v.push({ atomId: id, code: "strengthened", detail: m[0] });
    // Causality must not be introduced, and association must not become causation.
    const pc = causalOf(p).filter((c) => c.kind === "causal");
    for (const c of pc) {
      const inOriginal = origCausal.some((o) => o.kind === "causal" && (o.cue === c.cue || (o.cue.startsWith("intervention") && c.cue.startsWith("intervention"))));
      if (!inOriginal) v.push({ atomId: id, code: origCausal.some((o) => o.kind === "association") ? "association_to_causation" : "causality_introduced", detail: c.cue });
    }
    // Datasets / metrics / settings that bound the span must remain ("better on GLUE" ≠ "better").
    const pn = norm(p);
    for (const c of contextsOf(src)) if (!pn.includes(norm(c))) v.push({ atomId: id, code: "context_dropped", detail: c });
    for (const c of conditionsOf(src)) if (!pn.includes(norm(c.text))) v.push({ atomId: id, code: "condition_dropped", detail: c.text });
    // No invented entities.
    // (case-insensitive against the original TEXT: "masked language modeling" re-capitalised at the
    // start of an atom is not a new entity)
    for (const e of entitiesOf(p)) if (!origEntities.has(e.toLowerCase()) && !original.toLowerCase().includes(e.toLowerCase())) v.push({ atomId: id, code: "entity_introduced", detail: e });
    // Lexical fidelity (conservative by design): an atom may not drop a content word of its own source
    // spans, nor introduce a content word absent from the original claim. Paraphrasing decomposers are
    // therefore flagged — a deliberate safety-first choice; relaxing it needs evidence from train/dev.
    const pw = new Set(contentWords(p));
    for (const w of new Set(contentWords(src))) if (!pw.has(w)) v.push({ atomId: id, code: "word_dropped", detail: w });
    const ow = new Set(contentWords(original));
    for (const w of pw) if (!ow.has(w)) v.push({ atomId: id, code: "word_introduced", detail: w });
  });
  // Every original quantity must be carried by some atom; the atoms must cover the claim.
  for (const q of origQuantities) if (!atoms.some((a) => parseQuantities(a.proposition).some((x) => x.value === q.value))) v.push({ code: "number_dropped", detail: q.text });
  const covered = new Set(atoms.flatMap((a) => contentWords(textOfSpans(original, a.spans))));
  const words = contentWords(original);
  if (words.length && words.filter((w) => covered.has(w)).length / words.length < COVERAGE_MIN) v.push({ code: "coverage_low", detail: `${words.filter((w) => covered.has(w)).length}/${words.length} content words covered` });
  return v;
}

// ---------------------------------------------------------------------------------------------------
// Building atoms and running a decomposer safely
// ---------------------------------------------------------------------------------------------------
export function buildAtom(original: OriginalClaim, index: number, p: ProposedAtom, decomposer: { id: string; version: string }): AtomicClaim {
  const a = analyzeClaim(p.proposition);
  return {
    id: `${original.id}#a${index + 1}`,
    originalId: original.id,
    spans: p.spans,
    proposition: p.proposition,
    attributes: a.attributes,
    entities: a.entities,
    quantities: a.quantities,
    qualifiers: a.qualifiers,
    conditions: a.conditions,
    comparisons: a.comparisons,
    causal: a.causal,
    temporal: a.temporal,
    decompositionConfidence: p.confidence ?? (p.verbatim ? 1 : 0.5),
    provenance: { decomposer: decomposer.id, version: decomposer.version, verbatim: Boolean(p.verbatim) },
  };
}

/** The whole claim as one verbatim atom — the safe fallback. */
export function wholeClaimAtom(original: OriginalClaim, decomposer = { id: "whole-claim", version: "1" }): AtomicClaim {
  return buildAtom(original, 0, { proposition: original.text, spans: [[0, original.text.length]], verbatim: true, confidence: 1 }, decomposer);
}

export async function decompose(original: OriginalClaim, decomposer: Decomposer): Promise<Decomposition> {
  const tag = `${decomposer.id}@${decomposer.version}`;
  let proposal: DecompositionProposal | { failed: string };
  try {
    proposal = await decomposer.propose(original);
  } catch (e) {
    return { status: "failed", original, reason: `decomposer error: ${(e as Error).name}`, decomposer: tag };
  }
  if ("failed" in proposal) return { status: "failed", original, reason: proposal.failed, decomposer: tag };
  if (!proposal.atoms.length || proposal.atoms.length > MAX_ATOMS) return { status: "failed", original, reason: `atom count ${proposal.atoms.length} outside 1..${MAX_ATOMS}`, decomposer: tag };
  const violations = validateDecomposition(original.text, proposal.atoms);
  if (violations.length) return { status: "unsafe", original, violations, fallback: wholeClaimAtom(original), decomposer: tag };
  const atoms = proposal.atoms.map((p, i) => buildAtom(original, i, p, decomposer));
  const relations: ClaimRelation[] = proposal.relations
    .filter((r) => atoms[r.from] && atoms[r.to])
    .map((r) => ({ type: r.type, from: atoms[r.from].id, to: atoms[r.to].id, ...(r.cue ? { cue: r.cue } : {}), ...(r.atom !== undefined && atoms[r.atom] ? { atomId: atoms[r.atom].id } : {}) }));
  return { status: "ok", original, atoms, relations, decomposer: tag };
}

/** Upper bound on atoms per claim (bounds cost and over-fragmentation). */
export const MAX_ATOMS = 6;

// ---------------------------------------------------------------------------------------------------
// Reference rule-based decomposer — deterministic, conservative, verbatim where possible.
// It only splits patterns it can split without rewording beyond re-attaching a shared subject;
// everything else becomes ONE atom. It exists to exercise the pipeline and as a measurable baseline,
// not as the production decomposer (that choice waits for train/dev evaluation).
// ---------------------------------------------------------------------------------------------------
const VERB = String.raw`(?:train|trains|achieve|achieves|achieved|has|have|had|is|are|was|were|use|uses|used|report|reports|reported|perform|performs|improve|improves|reduce|reduces|outperform|outperforms|require|requires|reach|reaches|obtain|obtains|learn|learns|scale|scales|corrupt|corrupts|mask|masks|cut|cuts|share|shares|replace|replaces)`;

export const ruleBasedDecomposer: Decomposer = {
  id: "rules",
  version: "1",
  usesGenerativeModel: false,
  async propose(claim) {
    const t = claim.text.replace(/\s+$/, "");
    const end = t.endsWith(".") ? t.length - 1 : t.length;
    const body = t.slice(0, end);

    // (1) Causal explanation: "<effect> because/due to <cause>". Atoms: effect parts, cause, and the
    //     causal link itself (the whole claim, verbatim) with an EXPLAINS relation.
    const causal = /\s+(because(?: of)?|due to)\s+/i.exec(body);
    if (causal) {
      const effect = body.slice(0, causal.index);
      const causeStart = causal.index + causal[0].length;
      const effectAtoms = splitConjunction(effect, 0);
      const cause: ProposedAtom = { proposition: body.slice(causeStart), spans: [[causeStart, end]], verbatim: true, confidence: 1 };
      const link: ProposedAtom = { proposition: t, spans: [[0, t.length]], verbatim: true, confidence: 1 };
      const atoms = [...effectAtoms, cause, link];
      const causeIdx = effectAtoms.length, linkIdx = effectAtoms.length + 1;
      return {
        atoms,
        relations: [
          ...effectAtoms.slice(1).map((_, i) => ({ type: "AND" as const, from: 0, to: i + 1 })),
          // The cause is proposed as the explanation of the FIRST effect clause (the clause the
          // connective attaches to grammatically); the link atom carries the causal claim itself.
          { type: "EXPLAINS" as const, from: causeIdx, to: 0, cue: causal[1].toLowerCase(), atom: linkIdx },
        ],
      };
    }

    // (2) "Both X and Y <predicate>" → "X <predicate>" AND "Y <predicate>".
    // Entity names: one capitalised/alphanumeric token, optionally followed by another capitalised or
    // numeric token ("BERT", "T5", "Model A") — never a lower-case verb.
    const both = /^Both ([A-Z][\w.-]*(?: [A-Z0-9][\w.-]*)?) and ([A-Z][\w.-]*(?: [A-Z0-9][\w.-]*)?) (.+)$/.exec(body);
    if (both) {
      const [, x, y, pred] = both;
      const xs = body.indexOf(x), ys = body.indexOf(y, xs + x.length), ps = body.lastIndexOf(pred);
      return {
        atoms: [
          { proposition: `${x} ${pred}.`, spans: [[xs, xs + x.length], [ps, ps + pred.length]], verbatim: false, confidence: 0.9 },
          { proposition: `${y} ${pred}.`, spans: [[ys, ys + y.length], [ps, ps + pred.length]], verbatim: false, confidence: 0.9 },
        ],
        relations: [{ type: "AND", from: 0, to: 1 }],
      };
    }

    // (3) "S V better than T on C1 but worse on C2" → two contrasting comparisons with the same frame.
    const contrast = new RegExp(String.raw`^(.+?) (${VERB}) (better|worse|faster|slower|higher|lower) than (.+?) on (.+?) but (better|worse|faster|slower|higher|lower) on (.+)$`, "i").exec(body);
    if (contrast) {
      const [, s, v, c1, target, ctx1, c2, ctx2] = contrast;
      const cut = body.indexOf(" but ");
      const c2s = body.indexOf(c2, cut);
      return {
        atoms: [
          { proposition: `${body.slice(0, cut)}.`, spans: [[0, cut]], verbatim: true, confidence: 1 },
          { proposition: `${s} ${v} ${c2} than ${target} on ${ctx2}.`, spans: [[0, s.length + v.length + 1], [c2s, end]], verbatim: false, confidence: 0.8 },
        ],
        relations: [{ type: "CONTRASTS", from: 0, to: 1, cue: "but" }],
      };
      void c1;
      void ctx1;
    }

    // (4) Shared-subject conjunction: "S V1 … and V2 …".
    const parts = splitConjunction(body, 0);
    if (parts.length > 1) return { atoms: parts.map((p) => ({ ...p, proposition: p.proposition.endsWith(".") ? p.proposition : `${p.proposition}.` })), relations: parts.slice(1).map((_, i) => ({ type: "AND" as const, from: 0, to: i + 1 })) };

    // (5) Otherwise: one verbatim atom.
    return { atoms: [{ proposition: t, spans: [[0, t.length]], verbatim: true, confidence: 1 }], relations: [] };
  },
};

/** Split "S V1 … and V2 …" (offset = position of `clause` in the claim). Returns [clause] if no safe split. */
function splitConjunction(clause: string, offset: number): ProposedAtom[] {
  const m = new RegExp(String.raw`^(.+?) (${VERB})\b(.+?) and (${VERB})\b(.+)$`, "i").exec(clause);
  if (!m) return [{ proposition: clause, spans: [[offset, offset + clause.length]], verbatim: true, confidence: 1 }];
  const [, subject, , , v2] = m;
  const andAt = clause.indexOf(` and ${v2}`);
  const second = clause.slice(andAt + 5);
  return [
    { proposition: clause.slice(0, andAt), spans: [[offset, offset + andAt]], verbatim: true, confidence: 1 },
    { proposition: `${subject} ${second}`, spans: [[offset, offset + subject.length], [offset + andAt + 5, offset + clause.length]], verbatim: false, confidence: 0.9 },
  ];
}
