# ADR 0016 — Verify Claim as a product feature (Milestone 5E)

**Status:** IN PROGRESS. Engineering decisions below are made; every quality threshold stays
PROVISIONAL until the second human annotation (M5F). Claimcheck TEST is unopened.

## Decision
`/verify` (nav "Verify Claim") runs the M5C engine end to end through the shared RAG stages — no second
RAG stack:

claim → NOT_VERIFIABLE pre-check (conservative: opinions / recommendations; anything with a quantity
passes) → rule-based decomposition with meaning safeguards (unsafe → whole claim as one atom) → per atom:
scope check (RLS + scope stage) → query embedding (owner-scoped cache) → dense-first ranking (document
prior / per-paper cap from M4) → de-duplication → optional `ClaimReranker` (OFF) → provenance check →
stance (batched structured LLM, one call per atom of ≤ 8 passages) → contract enforcement (closed label set,
verbatim quote, provenance from trusted inputs) → evidence matrix (one paper = one position) →
deterministic verdict rules (`PROVISIONAL_VERDICT_CONFIG`) → conjunction → deterministic cited explanation.

| choice | decision | evidence / reason |
|---|---|---|
| stance model | structured LLM, **Groq first** (gpt-oss-20b), Gemini fallback (`generateStructuredRaw({ prefer: "groq" })`) | the only configuration measured in M5D (dev S/X F1 0.84, contradiction recall 0.90); keeps Gemini's ~20 req/day for Research Chat. A fallback-model label is real but unmeasured → shown as `llm-fallback` in the trace |
| claim reranker | interface only, **off** | bge-reranker-v2-m3 improves dev R@5 0.43 → 0.74/0.83 but costs 14–28 s/query on CPU (ADR 0015). A reranker may only reorder/trim; a failure keeps retrieval order |
| local NLI | not used | rejected in M5D (contradiction recall ≤ 0.10) |
| explanation | deterministic template from the matrix, cites `E#` passages | no extra LLM call; nothing can be invented |
| numeric | rules (stated-precision) run as an **audit cross-check only** | tolerance policy (P009) undecided — must not decide verdicts yet; disagreements are shown to the user |
| UNAVAILABLE | any lost stance assessment (provider outage), a failing / missing classifier, decomposition failure or no scope | provider failure or missing evidence never becomes SUPPORTED |
| paired consistency | not wired | experimental (ADR 0015) |

## Interfaces
- `src/lib/claims/verify.ts` — engine (timings per stage, retrieval info, dedupe, reranker hook, outage rule).
- `src/lib/claims/product.ts` — pure view layer (verdict incl. UNAVAILABLE, explanation, papers, matrix,
  "Why this verdict?"). Scores are labelled classifier scores under provisional thresholds — never
  probabilities that the claim is true.
- `src/lib/verify/server.ts` — wiring (RLS user client, owner-scoped embedder, Groq-first stance).
- `verifyClaimAction` (server action, `requireUser` + zod validation); `/verify` page (protected route).
- Benchmark isolation: only those entry points may import the engine; `freeze` / `metrics` never reach
  production code (test).

## Validation — three kinds, never mixed
| kind | what it is | what it can and cannot say |
|---|---|---|
| **Deterministic / fake-provider tests** | `tests/claims/verify-claim.test.ts` (30), `tests/claims/verify-validation.test.ts` (19) — fake retrievers, stores, embedders, stance classifiers and providers through the real router | that the control flow, safety rules and aggregation behave as specified; nothing about model quality |
| **Live production-data checks** | real app, real user session, real Supabase / Gemini embeddings / Groq, on the one indexed paper | that the feature works end to end and what it costs; **3 examples are not an accuracy metric** |
| **Benchmark evaluation** | Claimcheck train/dev (ADR 0015) | model quality — blocked on the second annotation for thresholds; TEST unopened |

### Live checks (Dec 2026, project "Transformer Research Evaluation", 1 paper; none is a Claimcheck claim)
| claim | verdict | evidence | stance provider | embedding calls | retrieval | stance | total |
|---|---|---|---|---|---|---|---|
| The base Transformer model uses 8 attention heads. | SUPPORTED | Table 3 `h = 8` (p. 9); §3.2.2 (pp. 4–5) | groq/openai/gpt-oss-20b | 1 | 4.9 s | 2.1 s | 7.0 s |
| The Transformer was trained on 32 GPUs. | CONTRADICTED | "8 P100 GPUs" pp. 1, 2, 7, 8 | groq | 1 | 5.8 s | 1.6 s | 7.4 s |
| The base Transformer model was trained for 100,000 steps. | SUPPORTED | p. 7 "100,000 steps"; Table 3 base row | groq | 1 | 4.5 s | 1.8 s | 6.4 s |
| same claim repeated | SUPPORTED | same | groq | **0 (cache hit)** | 1.9 s | 1.8 s | 3.6 s |
API use: 4 Groq calls, 3 Gemini query embeddings, 0 Gemini generation calls, 0 fallbacks, 0 contract
violations. Expected verdicts in all three cases — a functional check, not a quality estimate.

### Bug found live and fixed
The numeric audit raised a user-facing warning ("disagrees with E7") whenever the deterministic number
rules decided a passage the stance reader had left undecided. In both runs the rules had bound
"100,000 steps" / "32 GPUs" to a different referent (the big model's 300K steps — the referent-binding
weakness measured in M5D), and E7 was not even shown (neutral passages are hidden). Fix: a check is a
**conflict** only when rules and reader take opposite decisive positions on the same passage; only conflicts
are shown to the user; other rule decisions appear in "Why this verdict?" as "rules … where the reader did
not decide". Regression tests 8 / 8b; confirmed live on the repeated run.

### Other fixes from the validation pass
- Mobile navigation lacked the Verify entry (the desktop sidebar had it) — added.
- Citation chips now open the evidence list and scroll to the cited passage; anchors are unique per run.
- The Documents page claimed "tables, figures and scans are not yet understood" (untrue since M3) — copy
  corrected; no behaviour change.
- Stance routing extracted into env-free helpers (`src/lib/ai/structured.ts`,
  `src/lib/verify/stance-completion.ts`) so Groq-first → Gemini → UNAVAILABLE is tested with fake providers.

## Latency budget (current) and target
| stage | cold (live) | cached query | notes |
|---|---|---|---|
| scope / auth | inside retrieval | inside retrieval | per-step timings now recorded (`scope_ms`, `embed_query_ms`, `dense_ms`, `doc_scores_ms`, `details_ms`) for the next runs |
| decomposition | ≤ 5 ms | ≤ 5 ms | deterministic |
| query embedding | ≈ 2.6–3.9 s (cold − cached retrieval) | 0 (owner-scoped cache) | Gemini, 1 per atom |
| retrieval (incl. embedding) | 4.5–5.8 s | 1.9 s | RLS RPCs over the network |
| reranking | 0 | 0 | off |
| stance | 1.6–2.1 s | 1.8 s | 1 batched Groq call per atom (no stance cache) |
| aggregation + verdict | ≤ 2 ms | ≤ 2 ms | deterministic |
| **total** | **6.4–7.4 s** | **3.6 s** | single-atom claims |
**Engineering target (not a benchmark result):** ≤ 10 s per atom cold and ≤ 5 s cached when providers are
healthy; with providers degraded the stage deadlines bound each stance call at 45 s, after which the
claim is UNAVAILABLE.

## Retrieval / reranking decision (claim verification only)
Production uses the shared retriever (dense-first, M4 document routing) and `ClaimReranker` stays OFF.
M5D measured strong gains from a claim cross-encoder (dev R@5 0.43 → 0.74 at top-30, 0.83 at top-50;
one new top-5 miss) but 14–28 s/query on CPU — it needs faster hosting or a smaller model before it can be
interactive. No conditional reranking heuristic is used (none generalised from train to dev). This is
independent of Research Chat, where the same model hurt R@5 in M4 (ADR 0006 stands).

## Known limitations (M5E)
- **Weak quotes.** Live claim 1 cited a context-free run of table numbers ("512 2048 8 64 …") — verbatim and
  pointing at the right table, but uninformative. On the cached M5D outputs (80 decisive quotes, train/dev)
  no context-free quote occurred, so there is no data to justify a rejection or down-ranking rule, and a
  rule would risk rejecting legitimate table cells ("28.4") or equations. Documented for M5G; not fixed.
- **Conservative decomposition.** The rule decomposer splits shared-subject conjunctions ("X uses A and was
  trained for B") but leaves two-subject conjunctions as one atom; the stance call then judges the compound.
- **No multi-paper live check** (only one paper is indexed; no upload was made for this purpose) —
  multi-paper behaviour is covered by deterministic fixtures only.
- **No live check of the result view on a narrow screen**; the form and navigation were checked at 375 px.
- Thresholds, calibration, final stance selection: blocked on M5F.

## Cost per claim (measured on the live checks; M5D for token counts)
1 query embedding per atom (0 when cached for the owner) + 1 batched stance call per atom (~3.9k input /
1.0k output tokens at 8 passages, M5D measurement) + 0 explanation calls. A 1–2-atom claim = 1–2 LLM calls.

## Tests
`tests/claims/verify-claim.test.ts`: 30 deterministic cases (incl. 8b, numeric conflict vs undecided) (supported, contradicted, partial, mixed,
insufficient, not verifiable, multi-atom, numeric mismatch / approximate, tables, figures, provider outage,
partial outage, malformed output, classifier failure, embedding outage → lexical, reranker outage and
injection, prompt injection in evidence, forged provenance, invalid quote, unauthorised scope, foreign
documents, user-scoped wiring, determinism, duplicates / one paper one vote, papers without M4/M5
metadata). `tests/claims/verify-validation.test.ts`: 19 cases — stance routing through the real router
with fake providers (Groq first; Groq overloaded → Gemini; Groq malformed → Gemini; all down →
UNAVAILABLE; all malformed → never SUPPORTED), multi-atom claims through the real rule decomposer
(both supported; supported + contradicted; supported + insufficient; different sections; numeric +
factual; two-subject conjunction not split) and multi-paper aggregation (two support; support vs
contradiction; one insufficient; a 6-passage paper vs one contradicting paper; three papers; one paper's
evidence lost to an outage; one paper without provenance). Research Chat characterization snapshots
unchanged.

## Not done yet (blocked or pending)
- Thresholds, calibration and final stance selection — BLOCKED on the second annotation (M5F).
- Claim-retrieval architecture freeze (a production-safe reranker is still open).
