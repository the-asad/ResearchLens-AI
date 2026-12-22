/**
 * Stance evaluation pairs (Milestone 5D; no API; TRAIN + DEV only — test is never loaded).
 *
 *   gold pairs           — every Claimcheck gold evidence item, resolved to the production-style unit
 *                          that contains its anchor: a section_v1 chunk (prose) or the Docling table text
 *                          (tables). Label = the gold stance.
 *   constructed negatives — for each atom, the most lexically similar unit from the SAME paper(s) that is
 *                          on no gold page of the claim's root group and contains none of its anchors.
 *                          Label NEUTRAL *by construction* (topically relevant, not labelled as bearing).
 *                          Reported as a separate slice; never mixed into the primary gold-only metric.
 * Passage text is resolved at runtime from the local paper cache and never written to results.
 */
import { readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { loadClaimcheck, type Split } from "../load.mjs";
import { units } from "../../lab/m4-core.mjs";
import { tableToText, type DocIntelResult } from "../../../src/lib/rag/docintel";
import { groupsOf } from "../../../src/lib/claims/freeze";
import type { Claim, Stance } from "../../../src/lib/claims/schema";
import { normEvidence } from "../corpus.mjs";
import { parseQuantities } from "../../../src/lib/claims/numeric";

export type Unit = { unitId: string; paper: string; pageStart: number; pageEnd: number; modality: "prose" | "table"; text: string; section: string | null };
export type StancePair = {
  pairId: string;
  split: Split;
  kind: "gold" | "constructed_negative";
  claimId: string;
  origin: Claim["origin"];
  categories: string[];
  atomId: string;
  atomText: string;
  atomType: string;
  gold: Stance;
  unit: Unit;
};

let cachedUnits: Unit[] | null = null;
export function allUnits(): Unit[] {
  if (cachedUnits) return cachedUnits;
  const prose: Unit[] = units("section_v1").map((u, i) => ({ unitId: `${u.paper}:c${i}`, paper: u.paper, pageStart: u.pageStart, pageEnd: u.pageEnd, modality: "prose", text: u.content, section: (u as { section?: string }).section ?? null }));
  const tables: Unit[] = [];
  for (const paper of new Set(prose.map((u) => u.paper))) {
    const f = `eval/cache/docling/${paper}.json`;
    if (!existsSync(f)) continue;
    for (const t of (JSON.parse(readFileSync(f, "utf8")) as DocIntelResult).tables) {
      if (t.page === null || t.page === undefined) continue;
      tables.push({ unitId: `${paper}:t${t.index}`, paper, pageStart: t.page, pageEnd: t.page, modality: "table", text: tableToText(t), section: t.caption?.slice(0, 120) ?? null });
    }
  }
  return (cachedUnits = [...prose, ...tables]);
}

const n = (s: string) => normEvidence(s);
const onPages = (u: Unit, pages: number[]) => pages.some((p) => p >= u.pageStart && p <= u.pageEnd);
const STOP = new Set("a an the of to in on for and or but is are was were be been has have had with by as at from that this these those it its their than which".split(" "));
export const contentWords = (s: string) => new Set((s.toLowerCase().match(/[a-z0-9%^-]+(?:\.\d+)*/g) ?? []).filter((w) => !STOP.has(w)));
export const overlap = (atom: string, text: string) => {
  const a = contentWords(atom), t = contentWords(text);
  return a.size ? [...a].filter((w) => t.has(w)).length / a.size : 0;
};

export function buildPairs(splits: Split[]): { pairs: StancePair[]; unresolved: { claimId: string; atomId: string; paper: string; pages: number[] }[] } {
  if (splits.includes("test" as Split)) throw new Error("stance pairs are built from train/dev only");
  const claims = loadClaimcheck(splits);
  const all = loadClaimcheck(["train", "dev"]); // root groups need parents, which live in train/dev too
  const groups = groupsOf(all);
  const us = allUnits();
  const pairs: StancePair[] = [];
  const unresolved: { claimId: string; atomId: string; paper: string; pages: number[] }[] = [];
  const pid = (...xs: string[]) => createHash("sha1").update(xs.join("|")).digest("hex").slice(0, 12);

  for (const c of claims) {
    // Evidence anchors/pages of the whole root group — excluded when picking constructed negatives.
    const group = new Set(groups.get(c.id));
    const groupClaims = all.filter((x) => groups.get(x.id)!.some((g) => group.has(g)));
    const groupEvidence = groupClaims.flatMap((x) => x.atoms.flatMap((a) => a.evidence));
    for (const a of c.atoms) {
      for (const e of a.evidence) {
        const candidates = us.filter((u) => u.paper === e.paper && onPages(u, e.pages) && (e.modality === "table" ? true : u.modality === "prose") && e.evidence.some((x) => n(u.text).includes(n(x))));
        const unit = candidates.sort((x, y) => (x.modality === e.modality ? -1 : 1) - (y.modality === e.modality ? -1 : 1))[0];
        if (!unit) { unresolved.push({ claimId: c.id, atomId: a.id, paper: e.paper, pages: e.pages }); continue; }
        pairs.push({ pairId: pid(c.id, a.id, unit.unitId, e.stance), split: c.split, kind: "gold", claimId: c.id, origin: c.origin, categories: c.categories, atomId: a.id, atomText: a.text, atomType: a.type, gold: e.stance, unit });
      }
      // Constructed hard negative: same paper(s) as the claim's evidence (or its scope), not bearing.
      const papers = a.evidence.length ? [...new Set(a.evidence.map((e) => e.paper))] : c.scope === "corpus" ? null : c.scope;
      // Never use a unit that states any of the atom's numbers: a shared number is a likely (unlabelled)
      // support or contradiction, not a safe negative.
      const atomNumbers = parseQuantities(a.text).map((q) => q.text.replace(/[^0-9.]/g, "")).filter((x) => x.length > 0);
      const pool = us.filter((u) =>
        !atomNumbers.some((num) => n(u.text).replace(/,/g, "").includes(num)) &&
        (!papers || papers.includes(u.paper)) &&
        !groupEvidence.some((g) => g.paper === u.paper && onPages(u, g.pages)) &&
        !groupEvidence.some((g) => g.evidence.some((x) => n(u.text).includes(n(x)))));
      const best = pool.map((u) => ({ u, s: overlap(a.text, u.text) })).sort((x, y) => y.s - x.s)[0];
      if (best) pairs.push({ pairId: pid(c.id, a.id, best.u.unitId, "neg"), split: c.split, kind: "constructed_negative", claimId: c.id, origin: c.origin, categories: c.categories, atomId: a.id, atomText: a.text, atomType: a.type, gold: "NEUTRAL", unit: best.u });
    }
  }
  // De-duplicate identical (atom text, unit, label) pairs created by perturbation parents/children.
  const seen = new Set<string>();
  return { pairs: pairs.filter((p) => { const k = `${p.atomText}|${p.unit.unitId}|${p.gold}|${p.kind}`; if (seen.has(k)) return false; seen.add(k); return true; }), unresolved };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  for (const s of ["train", "dev"] as Split[]) {
    const { pairs, unresolved } = buildPairs([s]);
    const by = (k: StancePair["kind"]) => pairs.filter((p) => p.kind === k);
    const dist = (ps: StancePair[]) => Object.fromEntries(["SUPPORTS", "CONTRADICTS", "QUALIFIES", "NEUTRAL"].map((x) => [x, ps.filter((p) => p.gold === x).length]));
    console.log(s, JSON.stringify({ gold: dist(by("gold")), goldTable: by("gold").filter((p) => p.unit.modality === "table").length, constructedNegatives: by("constructed_negative").length, unresolved: unresolved.length, distinctAtoms: new Set(pairs.map((p) => p.atomText)).size }));
  }
}
