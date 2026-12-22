/**
 * M5C compatibility check (no API, TRAIN + DEV only — the test split is never loaded):
 *   - can every gold claim / gold atom be represented in the claim domain model?
 *   - do the deterministic attributes agree with the gold atom types?
 *   - does every numeric claim yield a parsed quantity?
 *   - do the gold atoms pass the meaning-preservation safeguards (i.e. could a decomposer that produced
 *     exactly the gold atoms be accepted)?
 *   - what does the reference rule-based decomposer do (informational; NOTHING is tuned on this)?
 *   npx tsx scripts/claims/m5c-representability.mts
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { loadClaimcheck } from "./load.mjs";
import { analyzeClaim } from "../../src/lib/claims/taxonomy";
import { buildAtom, decompose, ruleBasedDecomposer, validateDecomposition } from "../../src/lib/claims/decomposition";
import type { ClaimAttribute } from "../../src/lib/claims/model";

const claims = loadClaimcheck(["train", "dev"]);
const TYPE_TO_ATTR: Record<string, ClaimAttribute | null> = { numeric: "NUMERIC", comparative: "COMPARATIVE", causal: "CAUSAL", temporal: "TEMPORAL", universal: "UNIVERSAL", factual: null, definitional: null };

async function analyse(c: (typeof claims)[number]) {
  const original = { id: c.id, text: c.claim, projectId: "n/a", documentIds: null };
  const representable = c.atoms.every((a) => a.spans.every(([s, e]) => s >= 0 && e <= c.claim.length && s < e));
  const domainAtoms = c.atoms.map((a, i) => buildAtom(original, i, { proposition: a.text, spans: a.spans as [number, number][] }, { id: "gold", version: "claimcheck-v1" }));
  const typeMismatches = c.atoms.flatMap((a, i) => {
    const want = TYPE_TO_ATTR[a.type];
    return want && !domainAtoms[i].attributes.includes(want) ? [`${a.id}:${a.type}→missing ${want}`] : [];
  });
  const numericMissed = c.categories.includes("numeric") && !analyzeClaim(c.claim).quantities.length;
  const goldViolations = validateDecomposition(c.claim, c.atoms.map((a) => ({ proposition: a.text, spans: a.spans as [number, number][] })));
  const rule = await decompose(original, ruleBasedDecomposer);
  return {
    id: c.id, split: c.split, origin: c.origin, goldAtoms: c.atoms.length, representable,
    attributes: analyzeClaim(c.claim).attributes,
    typeMismatches, numericMissed,
    goldAtomViolations: goldViolations.map((v) => `${v.atomId ?? "claim"}:${v.code}${v.detail ? `(${v.detail})` : ""}`),
    ruleDecomposer: { status: rule.status, atoms: rule.status === "ok" ? rule.atoms.length : rule.status === "unsafe" ? 1 : 0 },
  };
}
const rows = await Promise.all(claims.map(analyse));

const count = (f: (r: (typeof rows)[number]) => boolean) => rows.filter(f).length;
const codes: Record<string, number> = {};
for (const r of rows) for (const v of r.goldAtomViolations) { const k = v.split(":")[1].replace(/\(.*$/, ""); codes[k] = (codes[k] ?? 0) + 1; }
const summary = {
  splits: "train+dev (test never loaded)",
  claims: rows.length,
  representableInDomainModel: count((r) => r.representable),
  claimsWithAttributeTypeMismatch: count((r) => r.typeMismatches.length > 0),
  numericClaimsWithoutParsedQuantity: rows.filter((r) => r.numericMissed).map((r) => r.id),
  goldDecompositionsPassingSafeguards: count((r) => !r.goldAtomViolations.length),
  goldViolationCodes: codes,
  ruleDecomposer: {
    ok: count((r) => r.ruleDecomposer.status === "ok"),
    unsafe: count((r) => r.ruleDecomposer.status === "unsafe"),
    failed: count((r) => r.ruleDecomposer.status === "failed"),
    sameAtomCountAsGold: count((r) => r.ruleDecomposer.status === "ok" && r.ruleDecomposer.atoms === r.goldAtoms),
  },
};
mkdirSync("eval/results/m5", { recursive: true });
writeFileSync("eval/results/m5/m5c-representability-train+dev.json", JSON.stringify({ summary, rows }, null, 1) + "\n");
console.log(JSON.stringify(summary, null, 1));
for (const r of rows.filter((x) => x.typeMismatches.length || x.goldAtomViolations.length || x.numericMissed)) console.log(r.id, r.typeMismatches.join(" "), r.goldAtomViolations.join(" "), r.numericMissed ? "NUMERIC-MISSED" : "");
