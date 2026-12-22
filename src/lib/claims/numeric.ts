/**
 * Numeric claim semantics (Milestone 5C). A number in a claim is not a string: "at least 90%",
 * "approximately 340M", "between 1 and 2 days" and "3.3 · 10^18 FLOPs" carry a comparator, a unit,
 * a scale and a context (metric, dataset) that verification must respect.
 *
 * Tolerance is a POLICY, chosen explicitly per verification run and recorded in the result — never an
 * implicit default. The P009 question ("334M" vs the paper's "340M") is deliberately left undecided:
 * `compareQuantities` reports how each policy would judge it, and adjudication picks the policy.
 */

export type Comparator = "=" | ">" | "<" | ">=" | "<=" | "~";

export type Quantity = {
  /** Exact source text of the quantity expression. */
  text: string;
  /** Character range in the source text. */
  span: [number, number];
  comparator: Comparator;
  /** Value in base units (e.g. 340M → 340000000; 90% → 90 with unit "%"). */
  value: number;
  /** Upper bound for ranges ("between 1 and 2 days", "10–15%"). */
  upper?: number;
  /** Unit after normalisation (%, params, GB, TB, days, hours, steps, BLEU, F1, bpc, FLOPs …) or null. */
  unit: string | null;
  isPercentage: boolean;
  /** Significant digits / decimal places as written — the precision the author committed to. */
  precision: { decimals: number; significant: number };
  /** Metric the number is a value of, when stated nearby (BLEU, F1, accuracy, bpc, perplexity, GLUE score). */
  metric?: string;
  /** Dataset / benchmark context when stated ("WMT 2014 English-to-German", "GLUE", "SQuAD 1.1"). */
  context?: string;
};

const SCALE: Record<string, number> = { k: 1e3, thousand: 1e3, m: 1e6, million: 1e6, b: 1e9, billion: 1e9, bn: 1e9, t: 1e12, trillion: 1e12 };
const UNIT_WORDS: [RegExp, string][] = [
  [/^(parameters?|params?)\b/i, "params"], [/^(gb)\b/i, "GB"], [/^(tb)\b/i, "TB"], [/^(mb)\b/i, "MB"],
  [/^(days?)\b/i, "days"], [/^(hours?|hrs?)\b/i, "hours"], [/^(steps?)\b/i, "steps"], [/^(layers?)\b/i, "layers"],
  [/^(heads?|attention heads?)\b/i, "heads"], [/^(bleu)\b/i, "BLEU"], [/^(f1)\b/i, "F1"], [/^(flops)\b/i, "FLOPs"],
  [/^(bits? per character|bpc)\b/i, "bpc"], [/^(gpus?)\b/i, "GPUs"], [/^(tokens?)\b/i, "tokens"], [/^(words?)\b/i, "words"],
  [/^(points?)\b/i, "points"], [/^(times|x)\b/i, "x"],
];
const METRICS = /\b(bleu|f1|accuracy|perplexity|bpc|bits per character|glue score|em|exact match|rouge(?:-[l12])?|mcc|spearman|pearson)\b/i;
const CONTEXTS = /\b(wmt ?20\d\d[^,.;]*?(?:english-to-(?:german|french)|en-de|en-fr)|en-de|en-fr|english-to-(?:german|french)|glue|squad(?: v?[12]\.[01])?|mnli|qnli|sst-2|race|enwik8|text8|wikitext-103|imagenet|cola|sts-b|mrpc|qqp|rte)\b/i;

/** Canonical dataset/benchmark key, so "WMT 2014 English-to-German" and a table header "en-de" agree. */
export function normContext(c: string | undefined): string | undefined {
  if (!c) return undefined;
  const s = c.toLowerCase();
  if (/english-to-german|en-de/.test(s)) return "en-de";
  if (/english-to-french|en-fr/.test(s)) return "en-fr";
  if (/squad/.test(s)) return s.includes("2.0") || s.includes("v2") ? "squad2" : "squad1";
  return s.replace(/\s+/g, " ").trim();
}

const COMPARATOR_CUES: [RegExp, Comparator][] = [
  [/(at least|no (?:fewer|less) than|≥|>=|a minimum of)\s*$/i, ">="],
  [/(at most|no more than|up to|≤|<=|a maximum of)\s*$/i, "<="],
  [/(more than|over|above|greater than|exceeds?|>)\s*$/i, ">"],
  [/(less than|fewer than|under|below|<)\s*$/i, "<"],
  [/(about|approximately|approx\.?|around|roughly|nearly|almost|~|≈|some)\s*$/i, "~"],
  [/(exactly|precisely)\s*$/i, "="],
];

/** "1,800" → 1800; unicode minus / en dash → "-". */
const parseNum = (s: string) => Number(s.replace(/,/g, "").replace(/[−–]/g, "-"));

function precisionOf(numText: string) {
  const plain = numText.replace(/,/g, "");
  const [, dec = ""] = plain.split(".");
  const digits = plain.replace(/^-/, "").replace(".", "").replace(/^0+/, "");
  return { decimals: dec.length, significant: Math.max(1, digits.replace(/0+$/, "").length || 1) };
}

/**
 * Extract every quantity from a claim or evidence sentence. Deterministic and conservative: bare years
 * (1900–2099 without a unit), section/table/equation numbers and digits inside identifiers ("P100",
 * "v2", "3.2.2") are not treated as measured quantities.
 */
export function parseQuantities(text: string): Quantity[] {
  const out: Quantity[] = [];
  // number · optional scientific exponent · optional range end · optional % · optional scale word ·
  // optional "+" ("1,800+" = at least 1,800). Scale words must not run into a following letter.
  const re = /(-?\d{1,3}(?:,\d{3})+(?:\.\d+)?|-?\d+(?:\.\d+)?)(?:\s*(?:·|×|x|\*)\s*10\^?\s*(-?\d+)|e(-?\d+))?(?:\s*(?:–|-|to|and)\s*(\d+(?:\.\d+)?))?(\s*(?:%|percent(?![a-z])))?(?:\s*(k|m|b|bn|t|thousand|million|billion|trillion)(?![a-z]))?(\+)?/gi;
  for (const m of text.matchAll(re)) {
    const [full, num, sci10, sciE, upperRaw, pct, scaleWord, plus] = m;
    const start = m.index!;
    const before = text.slice(Math.max(0, start - 30), start);
    // Digits glued to letters or dotted numbers are identifiers, not quantities ("P100", "B2", "3.2.2").
    if (/[a-z_]$/i.test(before)) continue;
    if (/\d\.$/.test(before)) continue;
    if (/(table|figure|fig\.|section|eq\.|equation|row|layer)\s*$/i.test(before)) continue;
    const rest = text.slice(start + full.length);
    // A unit glued to the number ("160GB", "16GB", "4.7x") is part of the quantity; any other letters
    // mean the digits belong to an identifier.
    const glued = /^(gb|tb|mb|kb|x)(?![a-z])/i.exec(rest);
    if (/^\.\d/.test(rest) || /^\d/.test(rest) || (/^[a-z]/i.test(rest) && !glued)) continue;
    let value = parseNum(num);
    if (!Number.isFinite(value)) continue;
    const exp = sci10 ?? sciE;
    if (exp !== undefined) value *= 10 ** Number(exp);
    const scale = scaleWord ? SCALE[scaleWord.toLowerCase()] : 1;
    value *= scale;
    let upper = upperRaw !== undefined ? parseNum(upperRaw) * scale : undefined;
    if (upper !== undefined && upper < value) upper = undefined; // "2014-2015"-like noise
    const after = rest.trimStart();
    let unit: string | null = pct ? "%" : glued ? ({ gb: "GB", tb: "TB", mb: "MB", kb: "KB", x: "x" } as Record<string, string>)[glued[1].toLowerCase()] : null;
    if (!unit) for (const [rx, u] of UNIT_WORDS) if (rx.test(after)) { unit = u; break; }
    if (!unit && scaleWord && /^m$/i.test(scaleWord) && /param/i.test(text)) unit = "params";
    // Bare four-digit years are temporal anchors, not measured quantities.
    if (!unit && !pct && !scaleWord && exp === undefined && /^(19|20)\d\d$/.test(num)) continue;
    let comparator: Comparator = upper !== undefined || plus ? ">=" : "=";
    for (const [rx, c] of COMPARATOR_CUES) if (rx.test(before)) { comparator = c; break; }
    // In a flattened table row ("header = value | header = value") a value's metric and dataset come
    // from ITS OWN cell header only — never from a neighbouring cell.
    const cellStart = Math.max(text.lastIndexOf("|", start), text.lastIndexOf("\n", start), text.lastIndexOf("Row ", start));
    const cell = text.slice(cellStart + 1, start);
    const inTableCell = /=\s*$/.test(cell);
    const window = inTableCell ? cell : text.slice(Math.max(0, start - 60), Math.min(text.length, start + full.length + 60));
    const metric = METRICS.exec(window);
    const context = CONTEXTS.exec(window);
    out.push({
      text: full.trim(),
      span: [start, start + full.trimEnd().length],
      comparator,
      value,
      ...(upper !== undefined ? { upper } : {}),
      unit,
      isPercentage: Boolean(pct),
      precision: precisionOf(num),
      ...(metric ? { metric: metric[1].toLowerCase() } : {}),
      ...(context ? { context: context[1] } : {}),
    });
  }
  return [...out, ...wordQuantities(text, out)];
}

/** Number words and multiplicative words ("halves", "twice", "three times", "eight GPUs"). */
const WORD_NUMBERS: [RegExp, number, string | null][] = [
  [/\b(halv(?:e|es|ed|ing)|half)\b/gi, 0.5, "x"], [/\b(twice|double[sd]?|doubling)\b/gi, 2, "x"], [/\b(triple[sd]?|tripling|thrice)\b/gi, 3, "x"],
  [/\b(one|two|three|four|five|six|seven|eight|nine|ten|twelve|sixteen|hundred)\b(?= (?:times|layers|heads|gpus|days|hours|papers|models|tasks|datasets)\b)/gi, NaN, null],
];
const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, sixteen: 16, hundred: 100 };
function wordQuantities(text: string, already: Quantity[]): Quantity[] {
  const out: Quantity[] = [];
  for (const [re, value, unit] of WORD_NUMBERS) {
    for (const m of text.matchAll(re)) {
      if (already.some((q) => q.span[0] <= m.index! && m.index! < q.span[1])) continue;
      const v = Number.isNaN(value) ? WORDS[m[1].toLowerCase()] : value;
      const after = text.slice(m.index! + m[0].length).trimStart();
      let u = unit;
      if (!u) for (const [rx, uu] of UNIT_WORDS) if (rx.test(after)) { u = uu; break; }
      out.push({ text: m[0], span: [m.index!, m.index! + m[0].length], comparator: "=", value: v, unit: u, isPercentage: false, precision: { decimals: 0, significant: 1 } });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------
// Tolerance policies — explicit, named, recorded with every result.
// ---------------------------------------------------------------------------------------------------
export type NumericJudgement = "match" | "mismatch" | "incomparable";

export type TolerancePolicy = {
  id: string;
  description: string;
  /** Does the REPORTED quantity (from evidence) satisfy the CLAIMED quantity? */
  judge(claimed: Quantity, reported: Quantity): NumericJudgement;
};

const sameDimension = (a: Quantity, b: Quantity) => a.isPercentage === b.isPercentage && (a.unit === b.unit || a.unit === null || b.unit === null);

function satisfies(claimed: Quantity, reported: number, approxEqual: (a: number, b: number) => boolean): boolean {
  const c = claimed.value;
  switch (claimed.comparator) {
    // Bounds and ranges are strict: rounding tolerance applies only to "=" and "~" claims ("at least 90%"
    // is not satisfied by 88%, whatever the precision policy).
    case ">=": return claimed.upper !== undefined ? reported >= c && reported <= claimed.upper : reported >= c;
    case "<=": return reported <= c;
    case ">": return reported > c;
    case "<": return reported < c;
    default: return approxEqual(reported, c);
  }
}

/** Exact equality after unit normalisation; "~" claims are held to equality too. Strictest. */
export const EXACT: TolerancePolicy = {
  id: "exact-v1",
  description: "Equal after unit normalisation; approximate claims are held to equality too.",
  judge: (c, r) => (!sameDimension(c, r) ? "incomparable" : satisfies(c, r.value, (a, b) => a === b) ? "match" : "mismatch"),
};

/**
 * Rounding-aware: the values match if they agree when rounded to the coarser of the two stated
 * precisions (significant digits). "340M" (2 significant digits) is compatible with any value that
 * rounds to 340M at that precision.
 */
export const STATED_PRECISION: TolerancePolicy = {
  id: "stated-precision-v1",
  description: "Equal when rounded to the coarser of the two stated precisions (significant digits).",
  judge: (c, r) => {
    if (!sameDimension(c, r)) return "incomparable";
    const sig = Math.min(c.precision.significant, r.precision.significant);
    const round = (x: number) => (x === 0 ? 0 : Number(x.toPrecision(sig)));
    return satisfies(c, r.value, (a, b) => round(a) === round(b)) ? "match" : "mismatch";
  },
};

/** Relative tolerance (e.g. ±2 %) for = and ~ comparisons; bounds stay strict. */
export function relativeTolerance(pct: number): TolerancePolicy {
  return {
    id: `relative-${pct}pct-v1`,
    description: `Equal within ±${pct}% (relative) for = and ~ claims.`,
    judge: (c, r) =>
      !sameDimension(c, r) ? "incomparable" : satisfies(c, r.value, (a, b) => Math.abs(a - b) <= (pct / 100) * Math.max(Math.abs(a), Math.abs(b))) ? "match" : "mismatch",
  };
}

export const TOLERANCE_POLICIES: Record<string, TolerancePolicy> = {
  [EXACT.id]: EXACT,
  [STATED_PRECISION.id]: STATED_PRECISION,
  "relative-1pct-v1": relativeTolerance(1),
  "relative-2pct-v1": relativeTolerance(2),
};

/**
 * How every registered policy judges one claimed/reported pair — the input to an explicit
 * adjudication (e.g. P009), never an automatic decision.
 */
export function compareQuantities(claimed: Quantity, reported: Quantity, policies: TolerancePolicy[] = Object.values(TOLERANCE_POLICIES)) {
  return Object.fromEntries(policies.map((p) => [p.id, p.judge(claimed, reported)])) as Record<string, NumericJudgement>;
}
