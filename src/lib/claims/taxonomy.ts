/**
 * Deterministic claim analysis (Milestone 5C): attributes, qualifiers, comparisons, conditions,
 * causal and temporal markers, entities and quantities. No model, no network — every attribute is
 * traceable to a cue in the text, so it can be shown to the user and tested.
 *
 * Attributes are multi-label (see model.ts). The cue lists are deliberately explicit and conservative;
 * they were written from general scientific English, not tuned on any benchmark split.
 */
import type { CausalMarker, ClaimAttribute, Comparison, Condition, Qualifiers, TemporalScope } from "./model";
import { parseQuantities, type Quantity } from "./numeric";

const HEDGES = /\b(may|might|could|can|possibly|likely|unlikely|suggests?|suggested|indicates?|appears? to|seems? to|tends? to|is associated with|are associated with|associated with|correlates? with|correlated with|potentially)\b/gi;
const UNIVERSALS = /\b(always|never|all|every|any|none|no other|each and every|in all cases|without exception|universally|consistently)\b/gi;
const BOUNDS = /\b(at least|at most|approximately|about|roughly|around|nearly|almost|exactly|more than|less than|fewer than|up to|over|under)\b/gi;
const NEGATIONS = /\b(not|no|never|neither|nor|without|cannot|can't|doesn't|does not|did not|didn't|isn't|is not|aren't|are not|wasn't|was not|fails? to|unable to|lacks?)\b/gi;
const CAUSAL = /\b(because(?: of)?|due to|caused by|causes?|causing|leads? to|led to|results? in|resulted in|responsible for|explains?|explained by|is why|is what makes|thanks to|owing to|drives?|enables?|makes? it possible|therefore|thus|hence|so that)\b/gi;
const ASSOCIATION = /\b(associated with|correlates? with|correlated with|linked to|related to|co-occurs? with)\b/gi;
const COMPARATIVES: [RegExp, Comparison["direction"]][] = [
  [/\b(outperforms?|outperformed|beats?|surpass(?:es|ed)?|improves? (?:over|on|upon)|better than|superior to|exceeds?|higher than|more accurate than|stronger than)\b/gi, "better"],
  [/\b(underperforms?|worse than|inferior to|lower than|weaker than|falls? short of)\b/gi, "worse"],
  [/\b(faster than|quicker than|less(?: [a-z-]+){1,2} than|fewer(?: [a-z-]+){1,2} than|smaller than|cheaper than|lighter than)\b/gi, "lower"],
  [/\b(compared (?:with|to)|relative to|versus|vs\.?)\b/gi, "unknown"],
  [/\b(slower than|more time than|larger than|bigger than|more [a-z-]+ than|longer than)\b/gi, "higher"],
  [/\b(same as|equal to|matches|comparable to|on par with|as good as|similar to)\b/gi, "equal"],
  [/\b(differs? from|different from|unlike)\b/gi, "different"],
  // Bare comparatives ("trains faster because…", "worse on dataset Y"). "more/less than <number>" is a
  // numeric bound, not a comparison, so more/less are excluded here.
  [/\b(better|worse|faster|slower|fewer|higher|lower|larger|smaller|cheaper)\b(?!\s+than\s+\d)/gi, "unknown"],
];
const CONDITIONS = /\b(if|when|whenever|unless|provided that|only when|under|given|for (?:small|large|long|short|base|big)|in the (?:[a-z-]+ )?setting|with (?:a |an )?[a-z-]+ (?:of|size)|on (?=[A-Z0-9]))/g;
const TEMPORAL = /\b(later|earlier|before|after|previously|subsequently|first|then|since|until|newer|older|recent(?:ly)?|follow-up|followed|preceded|prior work|subsequent work|was published|published)\b/gi;
const YEAR = /\b(19[5-9]\d|20[0-4]\d)\b/g;
/** Entity heuristic: model / dataset / metric names (capitalised, mixed case, digits, hyphens). */
const ENTITY = /\b(?:[A-Z][a-z]+ [A-Z](?![\w-])|[A-Z][A-Za-z0-9]*(?:[-.][A-Za-z0-9]+)*|[a-z]+[A-Z][A-Za-z0-9]*|[A-Z]{2,}[a-z]?[0-9]*)\b/g;
/** Interventions: "Removing / adding / increasing X improves / hurts Y" asserts a causal effect. */
const INTERVENTION = /\b(remov(?:e|es|ed|ing)|add(?:s|ed|ing)?|increas(?:e|es|ed|ing)|decreas(?:e|es|ed|ing)|replac(?:e|es|ed|ing)|reduc(?:e|es|ed|ing)|scal(?:e|es|ed|ing) up|shar(?:e|es|ed|ing)|using|training (?:longer|with))\b[^.;]{0,80}?\b(improv(?:e|es|ed)|hurts?|harm(?:s|ed)?|degrad(?:e|es|ed)|help(?:s|ed)?|boost(?:s|ed)?|lower(?:s|ed)?|rais(?:e|es|ed)|increas(?:e|es|ed)|decreas(?:e|es|ed)|reduc(?:e|es|ed)|match(?:es|ed)|does not (?:improve|hurt|help|change)|did not (?:improve|hurt|help|change)|has no effect|had no effect)\b/i;
const SENTENCE_START_WORDS = new Set(["The", "A", "An", "In", "On", "For", "This", "That", "These", "Those", "It", "Its", "Both", "Several", "Removing", "Increasing", "Adding", "Using", "With", "When", "If", "Each", "All", "Some", "Most", "No", "Not", "And", "But", "Or", "Because", "Researchers", "Transformers", "Models", "Self-attention"]);

const uniq = <T,>(xs: T[]) => [...new Set(xs)];
const cues = (text: string, re: RegExp) => uniq([...text.matchAll(re)].map((m) => m[0].toLowerCase()));

export function qualifiersOf(text: string): Qualifiers {
  return { hedges: cues(text, HEDGES), quantifiers: uniq([...cues(text, UNIVERSALS), ...cues(text, BOUNDS)]), negations: cues(text, NEGATIONS) };
}

export function entitiesOf(text: string): string[] {
  return uniq([...text.matchAll(ENTITY)].map((m) => m[0]).filter((e) => !SENTENCE_START_WORDS.has(e) && e.length > 1));
}

/** Datasets / benchmarks / settings that bound a statement ("on GLUE", "on WMT 2014 English-to-German"). */
export function contextsOf(text: string): string[] {
  const named = [...text.matchAll(/\b(?:on|for|in) (?:the )?((?:[A-Z][\w.-]*|\d{4})(?: [A-Z0-9][\w.-]*| \d{4}| v?\d(?:\.\d)?)*(?: (?:English-to-[A-Z][a-z]+|benchmark|dataset|task|leaderboard))*)/g)].map((m) => m[1]);
  const generic = [...text.matchAll(/\b(?:on|for|in) (?:the )?((?:dataset|benchmark|task|split|setting) [A-Z0-9][\w-]*)/g)].map((m) => m[1]);
  return uniq([...named, ...generic].map((c) => c.replace(/[.,;:]+$/, ""))).filter((c) => c && !SENTENCE_START_WORDS.has(c));
}

export function comparisonsOf(text: string): Comparison[] {
  const out: Comparison[] = [];
  const seen = new Set<number>();
  for (const [re, direction] of COMPARATIVES) {
    for (const m of text.matchAll(re)) {
      if ([...seen].some((s) => Math.abs(s - m.index!) < 3)) continue;
      seen.add(m.index!);
      const after = text.slice(m.index! + m[0].length);
      const raw = /^\s*(?:than\s+|over\s+|on\s+)?((?:[A-Z][\w.-]*|recurrent|convolutional|standard|vanilla|prior|previous|static|dynamic|full)(?:[ -][\w.-]+){0,3})/.exec(after)?.[1];
      // A target stops at the first condition / clause boundary ("recurrent layers when n…").
      const target = raw?.split(/\s+(?:when|if|on|for|because|but|and|while|whereas|under|in)\b/)[0].replace(/[.,;:]+$/, "");
      // Contexts that bound THIS comparison: up to the next clause connective ("… on X but worse on Y").
      const clause = after.split(/\b(?:but|whereas|while|although|however)\b/)[0];
      out.push({ cue: m[0], direction, subject: entitiesOf(text.slice(0, m.index!)).at(-1), ...(target ? { target } : {}), contexts: contextsOf(clause) });
    }
  }
  return out;
}

export function conditionsOf(text: string): Condition[] {
  return [...text.matchAll(CONDITIONS)]
    .map((m) => ({ cue: m[0].trim(), text: text.slice(m.index!, Math.min(text.length, m.index! + 60)).split(/[,.;]/)[0] }))
    .filter((c) => !(c.cue === "on" && !/^on (?:[A-Z]|\d)/.test(c.text)));
}

export function causalOf(text: string): CausalMarker[] {
  const assoc = cues(text, ASSOCIATION).map((cue) => ({ cue, kind: "association" as const }));
  const causal = cues(text, CAUSAL).map((cue) => ({ cue, kind: "causal" as const }));
  const intervention = INTERVENTION.exec(text);
  // Decision (M5C review): CAUSAL only from explicit causal connectives and intervention phrasing
  // ("Removing X improves Y"). A plain effect verb ("X reduces Y", "X lowered Y") stays FACTUAL, so
  // ordinary factual claims do not require controlled (ablation) evidence to be SUPPORTED.
  if (intervention && !assoc.length) causal.push({ cue: `intervention: ${intervention[1].toLowerCase()} … ${intervention[2].toLowerCase()}`, kind: "causal" });
  return [...causal, ...assoc];
}

export function temporalOf(text: string): TemporalScope {
  return { cues: cues(text, TEMPORAL), years: uniq([...text.matchAll(YEAR)].map((m) => Number(m[1]))) };
}

export type ClaimAnalysis = {
  attributes: ClaimAttribute[];
  quantities: Quantity[];
  qualifiers: Qualifiers;
  comparisons: Comparison[];
  conditions: Condition[];
  causal: CausalMarker[];
  temporal: TemporalScope;
  entities: string[];
  contexts: string[];
};

/** Full deterministic analysis of one proposition. */
export function analyzeClaim(text: string): ClaimAnalysis {
  const quantities = parseQuantities(text);
  const qualifiers = qualifiersOf(text);
  const comparisons = comparisonsOf(text);
  const conditions = conditionsOf(text);
  const causal = causalOf(text);
  const temporal = temporalOf(text);
  const attributes = new Set<ClaimAttribute>(["FACTUAL"]);
  if (quantities.length) attributes.add("NUMERIC");
  if (comparisons.length) attributes.add("COMPARATIVE");
  if (causal.some((c) => c.kind === "causal")) attributes.add("CAUSAL");
  const contexts = contextsOf(text);
  // A stated condition OR a bounding context ("on GLUE", "on dataset X") limits where the claim holds.
  if (conditions.length || contexts.length) attributes.add("CONDITIONAL");
  if (temporal.cues.length || temporal.years.length) attributes.add("TEMPORAL");
  if (qualifiers.quantifiers.some((q) => /^(always|never|all|every|any|none|no other|each and every|in all cases|without exception|universally|consistently)$/.test(q))) attributes.add("UNIVERSAL");
  if (qualifiers.hedges.length || causal.some((c) => c.kind === "association")) attributes.add("HEDGED");
  if (qualifiers.negations.length) attributes.add("NEGATED");
  if (isCompound(text)) attributes.add("COMPOUND");
  return { attributes: [...attributes], quantities, qualifiers, comparisons, conditions, causal, temporal, entities: entitiesOf(text), contexts };
}

/** Several independently verifiable propositions joined by a clause-level connective. */
export function isCompound(text: string): boolean {
  return /\b(and|but|while|whereas|although|however)\b\s+(?:[a-z]+\s+){0,3}?(?:achieves?|has|have|is|are|was|were|uses?|reports?|performs?|trains?|improves?|reduces?|outperforms?|requires?|reaches?|obtains?|learns?|scales?|later)\b/i.test(text) ||
    /\b(because|due to|which (?:causes|explains|leads to))\b/i.test(text) ||
    /\bbut\b[^.]*\b(worse|better|lower|higher)\b/i.test(text);
}
