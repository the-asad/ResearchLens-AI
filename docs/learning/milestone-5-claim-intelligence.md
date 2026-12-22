# Claim intelligence — concepts behind Milestone 5 (interview companion)

How ResearchLens moves from "answer a question with citations" to "verify a scientific claim across
papers", and why each design choice is defensible. Code: `src/lib/rag/stages.ts`, `src/lib/claims/*`.
Decision records: ADR 0013 (provider reliability), ADR 0014 (claim architecture).

## 1. Why retrieval and verification are separate stages
Retrieval answers *where might the evidence be?*; verification answers *what does that evidence say
about this exact proposition?* Mixing them couples two error sources you need to measure separately:
a wrong verdict can come from missing the passage (a retrieval failure — Recall@K, paper coverage) or
from misreading it (a stance failure — macro-F1, contradiction recall). The refactor exposes retrieval
as reusable stages (`retrieveRanked`) so Research Chat, claim verification, paper comparison and
insights share one scoped, provenance-preserving foundation, and only Research Chat runs the answer
generator. A characterization test suite (19 snapshots of the old behaviour, including every store and
model call) proves the refactor changed nothing — the standard way to refactor code with no spec.

## 2. Relevance is not stance
The Research Chat grader scores *relevance* 0–3. A passage that flatly refutes a claim is maximally
relevant. Using relevance as support is the classic false-support bug ("the top passage mentions 15 %
masking, so the claim about 25 % is supported"). Stance has its own labels — SUPPORTS, CONTRADICTS,
QUALIFIES, NEUTRAL — and its own metrics; contradiction recall matters most because missing a
contradiction turns into a false SUPPORTED verdict.

## 3. Why the final verdict is not just an LLM answer
An LLM verdict is (a) not reproducible across calls and models, (b) injectable through retrieved text,
(c) not auditable — you cannot say which evidence produced it, and (d) not tunable against a
false-support budget. Here the verdict is computed by named, deterministic rules over a structured
evidence matrix; models only produce *inputs* (a decomposition proposal, stance labels with verified
quotes). Every verdict names its rule and the papers on each side. Rules are brittle in a different
way — the mitigation is the benchmark (Claimcheck), reason codes, and keeping thresholds provisional
until they are set on train/dev.

## 4. Why atomic decomposition matters — and why it is dangerous
"Transformers train faster and translate better because self-attention has fewer sequential steps"
contains three factual propositions and one causal one. Verified as a whole, one false part hides
behind true parts; verified per atom with conjunction semantics, the claim is never SUPPORTED unless
every part is. The danger is that decomposition rewrites the claim: "may help" becomes "helps",
"better on GLUE" becomes "better", "at least 90 %" becomes "90 %". So a decomposer only *proposes*;
deterministic checks compare every atom with the original wording (numbers, comparators, units,
negation, hedges, quantifiers, datasets, conditions, causal language, entities, dropped/added words).
If any check fails the claim is verified as one verbatim atom — uncertainty is returned instead of
invented structure. The checks are conservative by design: they also reject legitimate paraphrases
(3 of 64 train/dev gold decompositions), trading recall of fine-grained atoms for meaning safety.

## 5. Why causal claims are special
"A because B" is three claims: A, B, and "B explains A". A and B can both be true while the link is
false or merely asserted. Evidence for the link must be causal in kind — an ablation or controlled
comparison that isolates B — not two separate supporting passages. So the causal link is its own atom,
the stance layer records whether support is *controlled*, *author-attributed* or *associational*, and the
verdict rules return PARTIALLY_SUPPORTED (`author_attributed_causality`) when authors only assert the
mechanism. Associational language ("associated with") may never be upgraded to causal language.
Which claims count as causal is itself a design decision: here only explicit connectives ("because",
"due to", "leads to") and interventions ("Removing X improves Y") do. "ALBERT reduces its parameter
count" is treated as a factual statement about the model, not a causal hypothesis — otherwise almost
every descriptive sentence would demand ablation evidence.

## 6. Why numeric claims need explicit semantics
"About 340M", "at least 90 %", "10–15 %", "3.3 · 10^18 FLOPs" and "1,800+ times" differ in comparator,
range, scale and unit; and "41.8 BLEU" is true for English-to-French but false for English-to-German —
the context is part of the number. Each quantity is parsed into value, unit, comparator, range,
percentage flag, stated precision, metric and dataset. Matching is governed by a named tolerance
policy recorded with every result. Choosing that policy is a *labelling decision*, not an engineering
default: ALBERT's "334M" vs BERT's "340M" is a mismatch under exact, stated-precision and ±1 % policies
and a match under ±2 % — so it goes to adjudication instead of being silently decided by code.

## 7. Why provenance is preserved end to end
A research verdict is only as good as the user's ability to check it. Every evidence unit carries
document, title, page, section, chunk, modality (prose / table / figure caption / OCR / note),
derivation, table cells or figure provenance, OCR confidence, retrieval rank and score, and primary vs
secondary role. Units missing required provenance are rejected before stance classification, not
repaired. This also enables policy: OCR below a confidence floor, the user's own notes, and papers that
merely restate another paper's result cannot by themselves produce SUPPORTED.

## 8. Why stance classification is pluggable
The right stance model is an empirical question (deterministic numeric/table rules, a local NLI model, a
scientific NLI model, a cross-encoder, an LLM classifier or a cascade) with different cost, latency,
injection exposure and accuracy. A single batch interface, tagged `id@version`, lets every candidate be
scored on the same train/dev items with the same metrics and swapped without touching retrieval, the
matrix or the verdict rules. The contract wrapper rejects invalid labels and confidences and any quote
that does not occur verbatim in the evidence — which is what makes an LLM classifier unable to forge
support even if a retrieved paper contains a prompt injection.

## 9. Why one paper gets one vote
Ten passages from one verbose paper are not ten independent confirmations. The matrix summarises each
paper's passages into one position per atom; raw counts are kept for display only. A paper that both
supports and contradicts an atom (a result that holds for small models but not large ones) is recorded
as conditional rather than majority-voted. Disagreement *between* papers becomes MIXED_EVIDENCE,
labelled CONTEXT_DEPENDENT when the two sides report different conditions — disagreement is preserved,
never averaged into a fake consensus.

## 10. Why thresholds remain provisional
Every threshold (stance confidence, OCR floor, top-K evidence, coverage) is a placeholder chosen a
priori and stamped `PROVISIONAL, UNTUNED` in the recorded config. They will be fitted on Claimcheck
train/dev only after the second annotation (κ ≥ 0.70) — tuning on provisional labels would bake the
implementer's own judgement into the system, and tuning on test would make the reported numbers
meaningless. False-support rate is the primary metric they will be set against.

## Quick interview answers
- *What would you change at scale?* Shared provider-health state (Redis/DB), a learned aggregator
  trained on logged evidence matrices, a fine-tuned scientific NLI stance model with calibration, and a
  persisted, versioned claim/evidence store referencing evidence by content hash (chunk ids change on
  reprocessing).
- *Biggest risk today?* Labels are provisional and written by the implementer; the benchmark is small
  (passage overlap between splits is controlled with an evidence-disjoint headline slice).
- *What did you measure?* Refactor equivalence (19 snapshots), domain-model coverage of 64 train/dev
  claims, safeguard behaviour on gold decompositions, and provider latency before/after (423 s → 45 s
  worst case) — all without API calls.
