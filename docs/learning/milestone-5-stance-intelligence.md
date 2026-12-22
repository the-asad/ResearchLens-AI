# Evidence stance intelligence — Milestone 5D (interview companion)

What we measured when mapping *claim atom + evidence passage → SUPPORTS / CONTRADICTS / QUALIFIES /
NEUTRAL*, and how to defend the (deliberately provisional) conclusions. Numbers: ADR 0015 and
`eval/results/m5/stance-*.json` (withheld while annotation is open). Claimcheck train/dev only; test never opened.

## 1. Evaluate stance on gold evidence first
A wrong final verdict can come from retrieving the wrong passage or from misreading the right one. If you
only measure end to end, you cannot tell which to fix. So the primary metric feeds the classifier the
*gold* passage (the production-style chunk or table that contains the labelled anchor) and measures stance
alone; a separate run measures retrieved evidence → stance and attributes each error to retrieval (gold
passage not in the top K) or to the classifier. Result: with a local stand-in retriever, retrieval misses
caused more dev errors (17–19) than classification (9–13) — improving stance alone would not fix most
end-to-end failures.

## 2. Relevance is not stance — now measured, not asserted
A lexical-overlap classifier and a strong relevance cross-encoder (bge-reranker-v2-m3) both reach decent
SUPPORTS precision but **never** predict CONTRADICTS (recall 0) and label 20 % of contradicting passages as
supporting. A passage that refutes a claim is maximally *relevant* to it. This is the single most important
reason a claim verifier needs an entailment-style model, not a retriever score.

## 3. Rules: precise, narrow, and still useful
Deterministic numeric + negation rules (built on the M5C numeric layer) never hallucinate and are almost
perfectly calibrated when they speak — but they decide only 28 % of dev pairs and found no dev
contradiction, because real contradictions are comparatives ("trains faster" vs "3× slower"),
counter-examples to "always", and paraphrased negations. Errors found on train taught general lessons:
a number is evidence only with its referent ("450 % longer than *RNNs*" ≠ "450 % longer than *vanilla
Transformers*"), its own table-cell header (not the neighbouring column), the claim's subject, and strict
bounds ("at least 90 %" is not satisfied by 88 %, whatever the rounding policy). They stay as an audit
cross-check rather than the decider.

## 4. The LLM classifier: strongest, and still not trusted blindly
A batched structured LLM call (8 pairs, delimited untrusted text, one label + confidence + verbatim quote
per pair) is the only measured model that detects contradictions: dev contradiction recall 0.90 with zero
false support on contradicting gold pairs. Its weaknesses are exactly the dangerous ones: it cannot be
evaluated on QUALIFIES/NEUTRAL with this little data, and on topical-but-irrelevant passages it sometimes
says SUPPORTS with 0.95 confidence — once for a claim *and its negation* from the same passage. Self-reported
confidence is not calibration (dev ECE 0.12, worse on negatives). Hence: quote verification, a planned
paired-consistency check (a passage must not "support" both an atom and its negation), and no trust in
thresholds until they are fitted on double-annotated train/dev.

## 5. Quote verification: a guard against forged support, with a measured cost
Requiring a verbatim quote stops a classifier — or a prompt injection inside a paper — from inventing
support. Version 1 (verbatim substring) rejected 11 labels across train/dev, all of them correct: PDF text
has hyphenation breaks, the model elides with "…", tables are quoted cell by cell. Version 2 normalises both
sides and accepts at most four fragments that occur verbatim *in order*, and rejects any elision that skips
a negation ("It does … use dropout" cannot be cut from "It does not use dropout"). Safety checks need their
false-positive rate measured like any other component.

## 6. Why not a cascade (yet)?
"Cheap rules first, expensive model only when unsure" is the right shape for cost — but only if the cheap
stage is accurate where it decides. Here the rules-first cascade saved 21 % (dev) of LLM pairs and *lowered*
two-class F1 (0.84 → 0.81). A local NLI first stage was then measured (§6b) and saved ≤ 9 % — not adopted.

## 6b. Local NLI: the "obvious" fix that measured badly
An entailment model sounds like the right tool — it has a contradiction class. A strong one (DeBERTa-v3-
large, trained on MNLI/FEVER/ANLI/WANLI) passed every hand-made sanity case except comparison direction, then
failed on real papers: given a whole passage as premise it says *entailment* for most contradicted claims
(the passage is about the same thing — relevance again), and given single sentences it loses the context a
contradiction needs. Contradiction recall 0–0.10 vs 0.90 for the LLM. Lesson: NLI benchmarks use short,
clean premises; scientific PDF chunks are long, multi-topic and noisy. Measure on your own data before
building a cascade on a model's reputation. As a cheap first stage it saved ≤ 9 % of LLM pairs; as a
consistency checker it flagged correct supports and missed the real double-support case.

## 6c. Paired consistency
A classifier that "supports" both a claim and its negation from one passage is not reading the passage. The
LLM did this once in train (learned vs fixed positional encodings, both at 0.95). Four policies are
implemented and unit-tested — mark inconsistent, abstain, downgrade confidence, request more evidence — but
the *detector* is the open question: the checker must be at least as strong as the classifier it checks,
which means asking the LLM about the negated atom (extra calls, not yet run).

## 6d. Retrieval failures, classified
With a local stand-in retriever, the gold passage is in the top 5 for only 43 % of dev atoms. Almost every
miss is the right paper but the wrong section; most are ranking problems (gold at rank 6–30), which a
cross-encoder over the top 30 largely fixes (12 / 14 dev). Contradicted claims are harder to retrieve
because the query asserts something the paper never says.

## 6e. Evaluate a reranker on everything, not on its successes
Re-scoring only the misses showed 12/14 recoveries — but says nothing about damage. On all queries the
reranker still wins clearly (dev R@5 0.43 → 0.74, MRR 0.32 → 0.49) and costs one new top-5 miss. Two more
lessons: (1) the same model *hurt* question-answer retrieval in M4 — query type matters, so results do not
transfer; (2) every "only rerank when…" rule we tried either failed on dev or reranked almost everything.
Quality says "yes", the 14 s/query CPU latency says "not like this".

## 7. One paper, one position
Many passages from one paper collapse into one position per atom; raw passage stances stay for audit.
Support + support = SUPPORTS (no extra votes for verbosity); support + contradiction inside one paper =
MIXED_WITHIN_PAPER (usually different settings — never silently resolved); support + neutral = SUPPORTS.

## 8. What is blocked, honestly
- Four-class selection: QUALIFIES has 1 (train) / 3 (dev) gold pairs, NEUTRAL 2 / 1 — no valid per-class
  estimate. Needs the second annotation (and v1.1 claims) or external stance data (HealthVer, SciTab).
- A strong paired-consistency detector: needs extra LLM calls on negated atoms (approval).
- Thresholds and calibration: provisional until labels are double-annotated.

## Quick interview answers
- *Why not use the reranker score as support?* Measured: it cannot express contradiction (recall 0).
- *Why keep rules if they are weak?* They are exact where they speak and cost nothing; they cross-check
  numbers the LLM might misread.
- *How do you stop the LLM from fabricating support?* Delimited untrusted inputs, a closed label set, a
  quote that must occur in the passage (in order, no hidden negation), contract enforcement that cannot be
  overridden by extra output fields, deterministic verdict rules downstream.
- *What would you do with more budget?* Double-annotate, add HealthVer/SciTab for calibration, measure an LLM
  negation check, rerank retrieval candidates, and fit thresholds on train/dev against a false-support budget.
