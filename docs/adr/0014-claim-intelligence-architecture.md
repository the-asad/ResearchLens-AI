# ADR 0014 — Claim-intelligence architecture: shared evidence stages, validated decomposition, pluggable stance, rule-based verdicts

**Status:** accepted as a foundation (Milestone 5C). Components marked SKELETON are not wired to any UI
or API route and make no model calls by default.

## Context
Research Chat's pipeline was one function (`ask()`) mixing scope checks, retrieval, ranking, an LLM
relevance grader, sufficiency rules, expansion, generation and citation checks. Claim verification,
paper comparison and insights need the same retrieval and provenance foundation but must NOT run the
answer generator, and must reason about *stance* (support vs contradiction), not relevance.

## Decision
1. **Reusable stages** (`src/lib/rag/stages.ts`): `authorizeScope → analyzeScopedQuery → embedQuery /
   retrieveCandidates → rankCandidates → gradeCandidates (LLM) → selectEvidence → expandEvidence →
   generateGroundedAnswer (LLM) → validateGrounding`. Only the two stages whose names say so call a
   generative model. `retrieveRanked()` is the retrieval-only composite for non-chat consumers.
   `ask()` is now a composition; 19 characterization snapshots recorded from the pre-refactor code
   (results, traces and every store / grader / generator call) pass unchanged.
2. **Claim domain model** (`src/lib/claims/model.ts`): original claim → atomic claims with exact source
   spans, multi-label attributes (FACTUAL, NUMERIC, COMPARATIVE, CAUSAL, CONDITIONAL, TEMPORAL,
   UNIVERSAL, HEDGED, NEGATED, COMPOUND), entities, quantities, qualifiers, conditions, comparisons,
   causal and temporal markers, decomposition confidence and provenance. CAUSAL is assigned only for
   explicit causal connectives (because, due to, leads to, explains, …) and intervention phrasing
   ("Removing X improves Y"); a plain effect verb ("X reduces Y") stays FACTUAL (review decision), so
   ordinary factual claims do not need controlled evidence. Typed relations (AND,
   EXPLAINS, CONDITIONAL_ON, CONTRASTS, QUALIFIES). A causal "because" yields the cause, the effect AND
   the causal link as its own atom, because the link needs different evidence.
3. **Decomposition is proposal + validation** (`decomposition.ts`): any decomposer (rules today; LLM or
   trained model later) only proposes; deterministic checks reject changed numbers / comparators /
   units, flipped negation, dropped hedges or quantifiers, introduced causality, association turned into
   causation, dropped datasets / conditions, invented entities, and words dropped from or added to the
   source spans. Unsafe → the claim is verified as one verbatim atom (or stopped), never as drifted atoms.
4. **Numeric semantics** (`numeric.ts`): value, unit, comparator (=, >, <, ≥, ≤, ≈), ranges, percentages,
   scientific notation, metric and dataset context, stated precision. Tolerance is an explicit, named,
   recorded policy (exact / stated-precision / relative ±1 % / ±2 %); no default is chosen. P009 is
   judged per policy (exact, stated-precision, ±1 %: mismatch; ±2 %: match) and left to adjudication.
5. **Evidence contract** (`evidence.ts`): units without document, title, page, chunk, modality,
   derivation, retrieval info and text — or OCR/notes without recognition confidence — are rejected,
   not repaired. Primary/secondary role is `unknown` unless established.
6. **Stance is pluggable** (`stance.ts`): one batch interface for rules / NLI / cross-encoder / LLM /
   ensemble, tagged `id@version`; `assessStances` enforces the contract (known label, confidence in
   [0,1], quotes must occur verbatim in the evidence). No classifier is selected.
7. **Evidence matrix** (`matrix.ts`): atom × paper; many passages of one paper → one paper position
   (raw counts kept for display, never used as votes); in-paper support + contradiction = conditional.
8. **Verdict rules — SKELETON** (`verdict.ts`): eight named rules over paper positions; secondary-only
   support, notes and low-confidence OCR cannot make SUPPORTED; causal atoms need controlled evidence;
   claim verdict = conjunction. Config `verdict-rules-v0 (PROVISIONAL, UNTUNED)` is frozen and recorded.
9. **Orchestration — SKELETON** (`verify.ts`): `verifyClaim` with injected decomposer, retriever and
   stance classifier. Without an approved classifier it returns `stance_unavailable` — never a verdict.

Review decisions (M5C): decomposition safeguards stay strict on paraphrase until a back-entailment
check exists; the evidence matrix keeps one position per paper; CAUSAL only from explicit cues.

## Not decided here (waits for second annotation and approved external stance data)
The stance model and its calibration, verdict thresholds, the production decomposer, the numeric
tolerance policy (P009), primary/secondary detection, and whether to persist claims (no migration yet:
no persisted entity is needed to evaluate the engine on train/dev).

## Measured (no API)
- Research Chat: 19/19 pre-refactor characterization snapshots identical after the refactor.
- Claimcheck train+dev (64 claims; test never loaded): 64/64 representable in the domain model; 61/64
  attribute sets agree with gold atom types — H051's temporal sense is only implicit, and H007 / H054 are
  typed `causal` in the provisional gold but use plain effect verbs, which by decision are not CAUSAL
  (a type-labelling question for the second annotation; labels unchanged); every numeric claim
  yields a quantity; 61/64 gold decompositions pass the safeguards — the 3 that do not (H052, H057, P001)
  use paraphrased gold atoms, which the safeguards deliberately reject as decomposer output.
