# ADR 0015 — Evidence stance: what was measured, and why no production winner is chosen yet

**Status:** PROVISIONAL (Milestone 5D). Measured on Claimcheck-v1 **train + dev only** (test never opened);
labels are provisional (no second annotation yet); every threshold below is provisional.

## Three metrics, never substituted for one another
| layer | input → output | where measured |
|---|---|---|
| Retrieval quality | atom (query) → evidence passages (Recall@k, MRR, nDCG) | `retrieval-failures-*.json`, `rerank-full-*.json` |
| Stance quality | atom + **gold** evidence → SUPPORTS / CONTRADICTS / QUALIFIES / NEUTRAL | `stance-baselines-*`, `stance-llm-groq-*`, `stance-nli-*`, `stance-comparison-dev.json` |
| End-to-end verification | claim → retrieved evidence → stance → paper position → verdict | `stance-retrieved-k5-*.json` (local stand-in retriever, rules/lexical only) |
A stance number says nothing about retrieval, and a retrieval number says nothing about stance; end-to-end
results are reported only from runs that actually chain the stages.

## Scientific limitations (binding on every number here)
- QUALIFIES (1 train / 3 dev) and NEUTRAL (2 / 1) are too rare for trustworthy four-class model selection.
- Labels are provisional until the second human annotation; every threshold is provisional.
- Claimcheck TEST is unopened (no access log); nothing here was tuned or reported on it.
- Constructed negatives are unverified and reported separately from gold pairs.
- External data (SciTab, HealthVer) would be a separate benchmark, never training data or a threshold source
  for Claimcheck.

## Task and label semantics
Stance = how one evidence passage bears on one atomic claim (evidence-level inference, not answering):
- **SUPPORTS** — states the claim: numbers, comparison direction, scope and conditions agree.
- **CONTRADICTS** — incompatible: different value for the same quantity *and setting*, opposite direction,
  negation, or a counter-example to an "always / every / all" claim.
- **QUALIFIES** (mixed / qualified) — holds only partly or under a narrower condition, or the passage
  reports both supporting and opposing results.
- **NEUTRAL** (≙ insufficient at passage level) — topical but does not establish or refute the claim,
  including a correct fact about another model / dataset / setting.
Numbers use the deterministic M5C numeric layer (comparator, range, unit, metric, dataset context, explicit
tolerance policy). Bounds are strict; rounding tolerance applies only to "=" and "≈".

## Data (train / dev)
| | gold pairs | SUPPORTS | CONTRADICTS | QUALIFIES | NEUTRAL | + constructed negatives |
|---|---|---|---|---|---|---|
| train | 32 | 19 | 10 | 1 | 2 | 31 |
| dev | 36 | 22 | 10 | 3 | 1 | 31 |
Gold passages = the production-style unit (section_v1 chunk or Docling table text) containing each gold
anchor (85/85 resolved). Constructed negatives = most similar unit of the same paper(s) that is on no gold
page of the claim's root group, contains none of its anchors and none of its numbers — labelled NEUTRAL by
construction and **unverified** (inspection shows some are real support: label noise). QUALIFIES (1/3) and
NEUTRAL (2/1) are too rare for meaningful per-class metrics — **four-class selection is blocked by data.**

## Results (dev, gold evidence only — primary metric; 95 % bootstrap CI)
| classifier | macro-F1 (4-class) | S P/R | X P/R | X recall | decisive coverage / precision | ECE | Brier | latency p50 / p95 |
|---|---|---|---|---|---|---|---|---|
| always-SUPPORTS (floor) | 0.190 [0.15, 0.29] | 0.61 / 1.00 | – / 0 | 0 | 1.00 / 0.61 | 0.389 | 0.389 | ~0 |
| rules (numeric + negation) | 0.117 [0.07, 0.22] | 0.88 / 0.32 | – / 0 | 0 | 0.28 / 0.70 | 0.044 | 0.039 | <1 ms |
| lexical overlap (t = 0.65, fit on train) | 0.171 [0.12, 0.29] | 0.81 / 0.59 | – / 0 | 0 | 0.44 / 0.81 | 0.379 | 0.327 | <1 ms |
| relevance cross-encoder bge-reranker-v2-m3 (local, existing) | 0.143 [0.09, 0.25] | 0.77 / 0.46 | – / 0 | 0 | 0.36 / 0.77 | 0.322 | 0.241 | 417 / 897 ms per pair (CPU), +930 MB RSS |
| NLI DeBERTa-v3-large (MIT, q8 ONNX, local), whole passage (t = 0.9, fit on train) | 0.128 [0.08, 0.23] | 0.59 / 0.46 | – / 0 | 0 | 0.47 / 0.59 | 0.349 | 0.243 | 484 / 752 ms per pair (CPU), +935 MB RSS |
| NLI DeBERTa-v3-large, top-3 claim-matching sentences (t = 0.7, fit on train) | 0.158 [0.07, 0.31] | 0.88 / 0.32 | 0.50 / 0.10 | 0.10 | 0.28 / 0.80 | 0.646 | 0.583 | 179 / 259 ms per pair |
| **LLM structured (Groq gpt-oss-20b), quotes enforced** | **0.398 [0.34, 0.60]** | 0.88 / 0.64 | 0.82 / 0.90 | **0.90** | 0.75 / 0.85 | 0.121 | 0.145 | ~0.23 s per pair (8-pair batch ≈ 1.6–1.9 s) |

Two-class view (dev gold pairs labelled SUPPORTS or CONTRADICTS, n = 32): rules 0.24, lexical 0.35,
relevance CE 0.29, NLI passage 0.28, NLI sentences 0.33, **LLM 0.84 (quotes enforced) / 0.95 (raw
labels)**; contradiction recall 0 / 0 / 0 / 0 / 0.10 / 0.90 / 1.00; false support on CONTRADICTS 0 / 0.20 /
0.20 / **0.40** / 0 / **0** / 0. Topical constructed negatives labelled SUPPORTS: rules 0 %, lexical 16 %,
relevance CE 19 %, NLI passage 32 %, NLI sentences 10 %, LLM 6 %. Train (LLM): 4-class 0.524. Per-slice
dev accuracy (numeric / negation / qualifiers / comparison): `eval/results/m5/stance-comparison-dev.json` (withheld).

With constructed negatives (unverified): LLM 0.533; it labels 77 % of negatives NEUTRAL; the rest are a mix
of constructed-label noise and genuine **high-confidence false support** (e.g. one passage labelled SUPPORTS
for both "uses learned positional embeddings" and its opposite, confidence 0.95).

Retrieved evidence (separate; local bge-base stand-in retriever, top-5, prose only): gold evidence in the
top 5 for 59 % (train) / 43 % (dev) of atoms; atom-level stance accuracy (dev) rules 0.15, lexical 0.31; of
the dev errors 17–19 are retrieval misses vs 9–13 classifier errors — retrieval is the larger error source.

## Findings
1. **Relevance is not stance (measured).** Every relevance-type model (lexical overlap, a strong relevance
   cross-encoder) has contradiction recall 0 and labels some contradicting passages SUPPORTS (20 %).
2. **Rules are precise but rarely decisive.** After generic fixes found on train (referent binding, table
   cell context, subject anchoring, strict bounds) the rules decide 28 % of dev pairs at 70 % precision and
   detect no dev contradiction — dev contradictions are comparatives, counter-examples and paraphrased
   negations, which number/negation rules cannot read.
3. **The structured LLM is the only measured classifier that detects contradictions** (0.90 recall,
   zero false support on contradicting gold pairs) — but QUALIFIES (0/3) and NEUTRAL are unmeasurable, it is
   over-confident on topical negatives, and it costs provider calls.
4. **Quote verification is a safety feature with a cost.** v1 (verbatim) rejected 7 dev / 4 train labels,
   all of which were correct (PDF hyphenation, "…" elision, table cells). v2 accepts ≤ 4 in-order verbatim
   fragments after normalisation and rejects any elision that skips a negation; remaining rejections are PDF
   artefacts (e.g. "ver-sus"). Designed after inspecting dev quote failures — reported here as such.
5. **A rules-first cascade is NOT justified yet:** it saves 21 % (dev) / 8 % (train) of LLM pairs but lowers
   dev two-class F1 (0.84 → 0.81).
6. **Local NLI is not a stance decider on this data.** Sanity cases pass (label mapping verified: plain
   entailment, negation, numeric mismatch, topical neutral), but "3× slower" vs "trains faster" is read as
   entailment (0.63). On real pairs, whole-passage premises (≈1.1k chars, multi-topic, PDF-interleaved) push
   the model to *entailment* even for contradicted claims (passage-level P(entail) 0.57–0.94 on 9/10 dev
   contradictions) — the same relevance-is-not-stance failure, at a cost of 0.5 s/pair. Sentence premises
   remove false support but lose the context contradictions need (counter-example in a table, "rather than
   adversarially" two clauses away): contradiction recall 0.10.
7. **NLI-first cascade (cached LLM, 0 calls):** at the train-chosen threshold (0.95) NLI decides 5 % (train) /
   9 % (dev) of pairs; dev two-class 0.84 → 0.87 (one pair, n = 32). Lower thresholds save up to 43 % on train
   but raise train false support on contradictions to 0.3. Savings too small and too unstable to adopt.
8. **Paired consistency.** The LLM supported both members of one opposite-verdict pair from one passage
   (train: "learned positional embeddings" vs "fixed sinusoidal", both SUPPORTS at 0.95; dev: 0 of 7 such
   passage groups). NLI as the checker (contradiction(atom) or entailment(negated atom) ≥ t) flags **no**
   case at t ≥ 0.7 and at lower t flags mostly *correct* supports (train t = 0.5: 3 of 5 flags were true
   supports) — and it misses the known double support (P(contra) 0.07). Policies implemented and tested
   (`src/lib/claims/consistency.ts`, not wired): inconsistent / abstain / request-more-evidence remove the
   label from the decision; downgrade only changes calibration. A useful detector must be the *strong*
   classifier on the negated atom — i.e. extra LLM calls, not yet measured (needs approval). **Local NLI is
   not reliable enough to serve as the consistency checker.** The framework (model-agnostic signal +
   policies + deterministic tests) stays; checker and policy remain experimental.
9. **Retrieval is the larger error source** (local bge-base stand-in, `retrieval-failures-train+dev.json`):
   dev recall@5 0.43 (@10 0.66, @30 0.83). Of 20 dev misses: 14 ranking (gold at rank 6–30), 5 candidate
   depth (> 30), 1 table-only evidence; 19 / 20 are right paper, wrong section; 12 contain an identifier the
   gold chunk shares; 6 are contradicted claims (the query asserts what the paper does not say). A
   cross-encoder over the dense top 30 brings 12 / 14 dev ranking misses into the top 5.
10. **Full-set reranking (all 69 eligible train/dev atoms, `rerank-full-train+dev.json`).**
   | | R@1 | R@3 | R@5 | R@10 | MRR | nDCG@10 |
   |---|---|---|---|---|---|---|
   | train A dense | 0.21 | 0.50 | 0.59 | 0.68 | 0.38 | 0.44 |
   | train B dense 30 → CE | 0.53 | 0.59 | 0.82 | 0.82 | 0.61 | 0.65 |
   | train C dense 50 → CE | 0.56 | 0.62 | 0.82 | 0.88 | 0.64 | 0.69 |
   | dev A dense | 0.20 | 0.29 | 0.43 | 0.66 | 0.32 | 0.35 |
   | dev B dense 30 → CE | 0.34 | 0.60 | 0.74 | 0.83 | 0.49 | 0.54 |
   | dev C dense 50 → CE | 0.43 | 0.69 | 0.83 | 0.94 | 0.58 | 0.63 |
   Versus dense (B): improved dense hits 11 train / 5 dev; ranked worse 4 / 5 (1→3, 1→5, 3→4 …); new
   top-5 misses 0 / **1** (H057 a2, rank 1 → 7); ranking misses recovered 8 / 12. Numeric claims: dev R@5
   0.43 → 0.86 (B) / 0.93 (C). Gold-contradicted claims: dev R@5 0.40 → 0.60 / 0.80. Table-only evidence
   (1 per split) stays unreachable — tables are not in the prose index. Conditional reranking: no rule
   chosen on train is confirmed on dev — numeric-only (dev R@5 0.60), negation/comparative/universal wording
   (dev MRR 0.32 ≈ dense), weak dense margin (reranks 86 % of dev queries, ≈ rerank-all), weak top-1 (0.69);
   the gold-contradicted oracle is not deployable and gains little. **Rerank-all wins; no heuristic.**
   Cost on this CPU: dense 1–3 ms/query; CE 14.3 s p50 / 16.9 s p95 per query at depth 30, 27.6 / 43.1 s at
   depth 50; peak RSS 2.3 GB; full run 19 min (22 queries' scores reused from checkpoints). **Not
   interactive on CPU.** Contrast with ADR 0006 (M4, question → answer retrieval): the same model hurt
   R@5 there; claim statements are closer to passage wording, so the result does not transfer between query
   types and does not reopen the Research Chat decision.

## Decision (provisional)
- Interface fixed (M5C): rules, lexical, relevance and LLM classifiers all run behind `StanceClassifier`;
  `verifyClaim` depends on none of them. Every assessment carries stance, confidence, classifier
  `id@version`, evidence id, verified quote, rule / provider / model / latency / degraded metadata; no hidden
  reasoning is stored. A failing classifier → `stance_unavailable`; a degraded provider → explicit abstention.
- **Retrieval for claim verification needs a reranking stage** (measured, train-supported, dev-confirmed);
  the model / hosting is open: local bge-reranker-v2-m3 is too slow on CPU (14–28 s/query). End-to-end
  verification with reranked evidence and the LLM classifier has not been run (it needs LLM calls).
- **No production stance model is selected.** Leading candidate: the batched structured LLM classifier with
  quote verification v2 — pending (a) the second annotation, (b) external stance data for QUALIFIES /
  NEUTRAL, (c) a measured paired-consistency check. Local NLI (measured) is not adopted as decider, cascade
  stage or consistency checker. Rules stay as an audit cross-check, not a decider.
- Paper-level aggregation is unchanged (one position per paper); `paperPositionLabel` makes the cases
  explicit: support+support → SUPPORTS; contradict+contradict → CONTRADICTS; support+contradict →
  MIXED_WITHIN_PAPER (never collapsed); support+insufficient → SUPPORTS; qualified only → QUALIFIES.

## Rejected / deferred alternatives
- Relevance models as stance (lexical, bge-reranker-v2-m3): cannot contradict — rejected.
- Rules as the primary classifier: too little coverage — kept as cross-check.
- Rules-first cascade: no measured benefit yet — deferred.
- Gemini for stance evaluation: not used (free generation quota reserved for the product).
- Local NLI (DeBERTa-v3-large MNLI/FEVER/ANLI/Ling/WANLI, MIT, 643 MB q8): measured — rejected as decider
  (contradiction recall ≤ 0.10, whole-passage false support 0.40), as cascade stage (≤ 9 % savings, unstable)
  and as consistency checker (flags true supports, misses the known case). Model (git-ignored cache), adapter
  (`nliClassifier`), scripts and results are preserved as an experimental baseline.
  (Xenova/nli-deberta-v3-base was fetched under the earlier two-model approval before it was narrowed;
  it is not evaluated.)
- SciTab / HealthVer: require downloads — **awaiting approval**.

## Cost (measured, Groq free tier)
≈ 3.9k input + 1.0k output tokens per 8-pair batch; ≈ 1.6–1.9 s per batch. A typical claim (1–2 atoms × 8
evidence units) = 1–2 batched calls; responses cacheable by (atom, chunk content hash, model, prompt
version). The free tier's 8k tokens/min allows ≈ 1.5 batches/min — fine for interactive use, the binding
constraint for bulk evaluation. M5D used 51 Groq HTTP requests (19 rejected by a schema bug fixed here,
15 rate-limited retries, 17 successful; ≈ 67k input / 16.5k output tokens). 0 Gemini, 0 embedding calls.
NLI, consistency, cascade, comparison and retrieval-failure runs: 0 API calls (local ONNX + cached LLM output).

## Checkpoint verification (M5D evaluation checkpoint)
Typecheck, lint, the full unit suite (including the 19 Research Chat characterization snapshots) and the
production build pass; Claimcheck dataset/split hashes and migrations 00001–00009 are unchanged; the test
split is unopened. **The RLS isolation test (`npm run test:rls`) was NOT rerun for this checkpoint:** the
database host resolves only to an IPv6 address and the network used for this checkpoint has no IPv6 route,
so `psql` could not connect. No database code or migration changed in M5D, but RLS is not claimed as
passing here — rerun it from an IPv6-capable network (or via the Supabase connection pooler).
