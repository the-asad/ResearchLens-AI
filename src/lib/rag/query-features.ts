/**
 * Deterministic query analysis for adaptive retrieval (no LLM call).
 * Features are cheap lexical signals that predict when exact-term matching helps:
 * code-like identifiers (snake_case, CamelCase+digits, symbols like O(n^2)), acronyms, numbers,
 * quoted phrases, and comparison / multi-paper intent.
 */
export type QueryFeatures = {
  identifiers: string[];
  acronyms: string[];
  numbers: string[];
  quoted: string[];
  comparison: boolean;
  multiPaper: boolean;
  /** Asks about a table / tabulated result ("Table 3", "which row", "highest F1"). */
  table: boolean;
  /** Asks about a figure / graph ("Figure 2", "plot", "curve"). */
  figure: boolean;
  kind: "identifier" | "numeric" | "comparison" | "semantic";
};

const STOP_ACRONYMS = new Set(["I", "A", "WHAT", "HOW", "WHY", "WHICH", "DOES", "THE", "AND", "OR", "NOT"]);

export function analyzeQuery(q: string): QueryFeatures {
  const tokens = q.match(/[A-Za-z0-9_+\-^().]+/g) ?? [];
  const identifiers = tokens.filter(
    (t) => /_/.test(t) || /[A-Za-z]\d|\d[A-Za-z]/.test(t) || /^[A-Z][a-z]+[A-Z]/.test(t) || /\(.*\^.*\)|O\(/.test(t) || /[A-Za-z]\+$/.test(t),
  );
  const acronyms = tokens.filter((t) => /^[A-Z]{2,}[a-z]?$/.test(t) && !STOP_ACRONYMS.has(t));
  const numbers = tokens.filter((t) => /^\d+([.,]\d+)?%?$/.test(t));
  const quoted = [...q.matchAll(/["“']([^"”']{2,60})["”']/g)].map((m) => m[1]);
  // "each" / "both" are comparison cues only when they quantify several named works or an explicit
  // plural ("How do ALBERT and DistilBERT each…", "both papers"); "the dimension of each head" is not.
  const namedPair = /\b[A-Z][\w.-]*\s+(?:and|&)\s+[A-Z][\w.-]*/.test(q);
  const pluralWorks = /\b(papers|models|methods|works|approaches|studies)\b/i.test(q);
  const quantifier = /\b(both|each)\b/i.test(q) && (namedPair || pluralWorks);
  const comparison = quantifier || /\b(compare|comparison|versus|vs\.?|differ|difference|agree|disagree|contradict)\b/i.test(q);
  // Plural "which papers/models/methods", or an explicit "papers"/"across" scope.
  const multiPaper = comparison || /\bwhich (papers|models|methods|works)\b/i.test(q) || /\b(do|did) the papers\b|\bacross (the )?papers\b/i.test(q);
  const table = /\btable\s*\d+|\b(row|column|tabulated)\b|\b(highest|lowest|best|worst)\s+(score|f1|bleu|accuracy|result)/i.test(q);
  const figure = /\b(fig\.?|figure)\s*\d+|\b(plot|graph|curve|chart|diagram)\b/i.test(q);
  const kind = comparison ? "comparison" : identifiers.length + quoted.length > 0 || acronyms.length >= 2 ? "identifier" : numbers.length ? "numeric" : "semantic";
  return { identifiers, acronyms, numbers, quoted, comparison, multiPaper, table, figure, kind };
}

/**
 * Fusion weights chosen a priori (before evaluation): dense dominates for semantic questions;
 * lexical gets equal weight only when the query carries exact identifiers.
 */
export function fusionWeights(f: QueryFeatures): { dense: number; lexical: number } {
  if (f.kind === "identifier") return { dense: 1, lexical: 1 };
  if (f.kind === "numeric") return { dense: 1, lexical: 0.5 };
  return { dense: 1, lexical: 0.25 };
}
