# Claimcheck-v1 — annotation protocol and evaluation rules (Milestone 5A)

Claimcheck is the benchmark that gates Milestone 5 (claim verification and cross-paper reasoning). It is
built over the same 13-paper corpus as the retrieval benchmark (`eval/corpus/manifest.json`).

> **Withheld.** The benchmark data, labels, split, annotation sheets, authoring source, builder, annotation tools and per-claim results
> are not in this repository while annotation is open. The paths below describe the private working copy, and the scripts
> that read them need it.

| file | purpose |
|---|---|
| `eval/datasets/claimcheck-v1.json` | the claims and gold labels (generated — edit the source, not this file) |
| `eval/datasets/claimcheck-v1.split.json` | **frozen** train/dev/test assignment + content and label hashes |
| `eval/datasets/claimcheck-v1.adjudications.json` | the only allowed route for changing a test label |
| `eval/datasets/claimcheck-v1.annotation/blind-sheet.csv` | blind sheet for the second annotator |
| `scripts/claims/claimcheck-v1.source.mts`, `…compounds.mts` | authoring source |
| `scripts/claims/build-claimcheck.mts` | build, validate, freeze (refuses to break the freeze) |
| `scripts/claims/validate-claimcheck.mts` | every evidence anchor must occur on its page in the cached paper text |
| `scripts/claims/load.mts` | the only sanctioned loader; guards and logs test access |
| `scripts/claims/evaluate.mts` | scores a prediction file (all metric families) or a trivial baseline |
| `scripts/claims/annotation-kit.mts`, `agreement.mts` | blind sheet and Cohen's κ |
| `src/lib/claims/{schema,metrics,freeze}.ts` | schema, metrics and freeze logic (unit-tested) |

## 1. What a claim is
One declarative statement about the corpus papers, checkable against their text, tables or figure captions.
Each claim has ≥ 1 **atomic claim**; each atom keeps the character **spans** of the original claim it comes from.
Atom types: factual, numeric, comparative, causal, temporal, universal, definitional.

## 2. Verdicts (atom level, then claim level)
| verdict | rule |
|---|---|
| SUPPORTED | a primary source states it (conditions compatible); nothing accepted contradicts it |
| CONTRADICTED | a source states the opposite, a different value, or a **counter-example** to a universal claim |
| PARTIALLY_SUPPORTED | supported only under a narrower condition; scope overstated ("always", "every"); causal link only asserted by the authors; supported only by a **secondary** source |
| MIXED_EVIDENCE | independent papers disagree (`consensus` says whether conditions explain it) |
| INSUFFICIENT_EVIDENCE | nothing in scope bears on it (or only a different setting / a different paper) |
| NOT_VERIFIABLE | opinion or normative statement — a pre-check outcome, not a verdict about evidence |

**Claim verdict = conjunction of atom verdicts** (`aggregateConjunction`): any CONTRADICTED → CONTRADICTED;
else any MIXED → MIXED; all SUPPORTED → SUPPORTED; all INSUFFICIENT → INSUFFICIENT; otherwise PARTIALLY_SUPPORTED.
A compound claim with one false part is therefore never SUPPORTED.

Decision rules that keep labels consistent:
- Universal claim + reported counter-example → CONTRADICTED. Universal claim + evidence stated only under a
  narrower condition, opposite not reported → PARTIALLY_SUPPORTED (`scope_overstated`, `condition_mismatch`).
- Right number, wrong context (other model size, other dataset, base vs big, evaluation vs training) →
  CONTRADICTED when the paper reports the true value for that context, otherwise INSUFFICIENT (`numeric_context_mismatch`, `condition_mismatch`).
- Right finding, wrong paper → INSUFFICIENT_EVIDENCE (`entity_swap`); the correct paper's evidence is recorded as NEUTRAL.
- A later paper restating an earlier one is **secondary** evidence (`origin_paper`): it never counts as
  independent support; secondary-only support → PARTIALLY_SUPPORTED (`secondary_source_only`). When a
  secondary source misreports the primary source, the primary wins.
- Causal claims need causal evidence (ablation / controlled comparison). An authors' explanation without
  such evidence → PARTIALLY_SUPPORTED (`author_attributed_causality`).

## 3. Stances (per gold evidence item)
SUPPORTS · CONTRADICTS · QUALIFIES (supports under a condition / limits scope) · NEUTRAL (topical distractor or
the right fact for a different subject — kept to test that verifiers do not cite it as support).

## 4. Evidence and provenance
Every evidence item records paper, page(s), ≥ 1 short **anchor phrase**, modality (prose / table /
figure_caption), stance, independence (primary / secondary + origin paper) and optional conditions
(dataset, metric, setting, model). Anchors are short because two-column pdf.js text is scrambled; each must
occur (normalised) on the cited page — in pdf.js prose, or for tables in the production rendering of the
Docling table (`tableToText`). Every claim records label provenance: `method` (read_from_source /
source_asserted / constructed), `labeller`, `status` (provisional → double_annotated → adjudicated).

## 5. Origins and independence
| origin | wording by | label by | counts in headline |
|---|---|---|---|
| human_authored (H) | implementer | implementer, read from the cited pages | yes |
| paper_derived (P) | a corpus paper's authors (usually about another paper) | verified against the cited source | yes |
| synthetic_perturbation (S) | template edit of a parent claim | follows from the edit | no — robustness slice |
| synthetic_compound (C) | conjunction of two parents | conjunction of parent labels | no — robustness slice |

**Honest limitation.** All current labels are *provisional*: H and P labels were produced by the implementer
(AI-assisted), i.e. by the same party that will build the verifier. P claims make the *wording* independent,
not the label. The headline metric is computed on H + P only, with bootstrap intervals, and must be re-reported
after the blind second annotation (§6).

## 6. Double annotation (required before thresholds are trusted)
1. Build the package with `npx tsx scripts/claims/annotation-package.mts` and send ONLY
   `eval/annotation-handoff/claimcheck-v1-annotator2.zip`: the 72 independent claims in the blind sheet's
   shuffled order under opaque ids `A01`–`A72` (no labels), the guide, the 13 unique PDFs byte-identical to
   `eval/papers/`, `PAPERS.md` and `SHA256SUMS`. The opaque → Claimcheck id map stays PRIVATE in
   `eval/annotation-private/` (git-ignored, like the package). Never send this protocol, the dataset, the
   source files or repository access (they contain labels and label notes). The guide's examples use an
   invented paper; a unit test and the package verifier check that nothing quotes a benchmark claim.
   Evidence pages are PDF-viewer pages (first page of the file = 1).
2. The annotator fills `verdict` (and `consensus` for disagreements) plus the page used.
3. Map the returned opaque ids back with the private map, then `npx tsx scripts/claims/agreement.mts <sheet>`
   → Cohen's κ overall and per split, list of disagreements.
4. Target κ ≥ 0.70. Each disagreement is adjudicated by discussion; a changed label is recorded in
   `claimcheck-v1.adjudications.json` (`{id, field, from, to, reason, annotators, date}`) and in the source,
   and the claim's `label.status` becomes `adjudicated`. Test labels may change this way **only before the
   first test access**.

## 7. Splits and the freeze
- Assignment per **root group** (a root claim plus all claims derived from it) by
  `sha256('claimcheck-v1:' + root)` → 30 % train / 30 % dev / 40 % test. A perturbation can never leak into a
  different split from its parent; compounds use parents from one split only.
- Frozen on 2026-12-06. The builder refuses to move a claim, change a test claim's content, or change a test
  label without an adjudication entry (or at all once the test split has been read). New claims → a new version.
- Synthetic claims ≤ 40 % of test (enforced).
- **Use:** train — fitting (e.g. calibration temperature); dev — model / threshold / prompt selection;
  test — one final, logged evaluation per milestone decision (`CLAIMCHECK_FINAL=1`, `--final "<purpose>"`).
  Every test access is appended to `eval/results/m5/claimcheck-test-access.log`.

## 8. Metrics (src/lib/claims/metrics.ts)
- **Verdict:** accuracy, macro-F1, per-class P/R/F1, confusion; **false-support rate** P(pred SUPPORTED | gold ≠
  SUPPORTED) — the primary safety metric — plus false support on CONTRADICTED and on INSUFFICIENT/NOT_VERIFIABLE,
  false-contradiction rate. Missing predictions count as INSUFFICIENT and are listed.
- **Stance:** scored on gold evidence items (a gold item the verifier never surfaced counts as NEUTRAL): macro-F1,
  per-class P/R, contradiction recall/precision.
- **Retrieval:** per claim over bearing gold evidence: Recall@1/3/5/10, Hit@K, MRR, nDCG@10, paper coverage@10.
- **Grounding:** citation precision/recall, unsupported-sentence rate, numeric fidelity (same number normaliser as production).
- **Cross-paper:** disagreement preserved (non-consensus verdict **and** both sides cited), collapsed-to-consensus
  rate, paper coverage, evidence diversity.
- **Calibration:** ECE of verdict confidence. **Operations:** latency p50/p95, embedding and generative calls, cache-hit
  and fallback rates, cost.
- **Uncertainty:** 95 % percentile-bootstrap intervals on the headline (n is small).
- **Passage-leakage control:** the split prevents a perturbation sitting in another split from its parent,
  but 13 of 51 test claims (10 of 31 independent) cite evidence also cited by train/dev claims — including
  the only test MIXED claim. Every test report therefore also gives an **evidence-disjoint headline**:
  independent test claims none of whose bearing evidence *pages* appear in train/dev (14 claims; small —
  read with its interval).

Trivial baselines (train+dev, `--baseline`) show why accuracy alone misleads: "always SUPPORTED" scores 49 %
accuracy on independent claims with **100 % false support**.

## 9. External datasets (not downloaded — require approval)
| dataset | licence (as stated) | size | value for us |
|---|---|---|---|
| SciTab (XinyuanLu00/SciTab) | MIT | ~1.2k claims (paper; count not confirmed on the repo page) | table-based claims from CS papers (supports / refutes / NEI) — directly tests table-dependent stance (M5C/M5H) |
| HealthVer (sarrouti/HealthVer) | CC BY 4.0 | 14,330 evidence-claim pairs | large stance set (support / refute / neutral) to calibrate NLI thresholds; domain-shifted (health) |
| SciFact (allenai/scifact) | licence text not confirmed on the page | ~1.4k claims (paper) | the standard scientific claim-verification set; dev labels public, test via leaderboard; check licence first |
| Climate-FEVER (UZH) | licence not stated on the page | 1,535 claims / 7,675 pairs | disagreement-rich (claims with both supporting and refuting evidence); Wikipedia evidence — low priority |

They would be used to **select and calibrate** the stance stage, never as the headline score (domain shift).
