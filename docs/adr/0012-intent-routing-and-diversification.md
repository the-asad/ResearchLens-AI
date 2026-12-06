# ADR 0012 — Intent-routed evidence selection: per-paper cap for comparisons only; no lexical fusion or augmentation

**Diversification (13 papers; multi-paper n = 7, single-paper n = 38).**
| strategy | multi R@5 | multi R@10 | papers in top-5 | single MRR | single R@5 |
|---|---|---|---|---|---|
| dense | 0.631 | 0.774 | 2.14 | 0.667 | 0.947 |
| dense + ≤2 per paper (top-10) | **0.702** | 0.738 | **3.00** | 0.626 | **0.763** ✗ |
| dense + round-robin | 0.667 | 0.738 | 4.14 | 0.572 | 0.605 ✗ |
| dense + MMR (λ 0.7) | 0.548 | 0.702 | 2.57 | 0.655 | 0.895 |
| document prior + nothing | 0.631 | 0.631 ✗ | 1.57 | 0.698 | 0.947 |
Diversity helps comparisons and badly hurts single-paper questions; the document prior does the opposite.

**Intent detection** (deterministic `analyzeQuery`, no LLM): multi-paper precision 1.0 / recall 1.0 on the 45 answerable questions (7/7, 0 false positives). Caveat: rules and questions were written by the same person — expect lower accuracy on real phrasing; an LLM classifier was not added because the deterministic rule already separates this benchmark and would cost a generative call per question.

**Lexical augmentation.** Adding up to 10 lexical-only candidates beyond the dense top-30: 450 added, **1** relevant (X03); dense top-30 missed only 4 evidence groups and lexical recovered 1. Equal RRF already measured harmful (M3).

**Near-duplicates.** 0 cross-paper pairs at cosine ≥ 0.95 and 4 within-paper shingle-overlap pairs among 782 chunks — duplicate claims are not a driver here; the existing provenance-preserving dedup (shingle containment) is kept, claim clustering is not justified.

**Decision.** Single-paper intent → document prior (ADR 0011). Multi-paper intent → dense order with at most 2 chunks per paper in the top 10, plus the existing cross-paper sufficiency rule. Lexical search is used only as a fallback when dense retrieval is unavailable.

**Real-phrasing correction (end-to-end run, 2026-12-06).** The caveat above materialised on the first
real Research Chat question: "…what is the dimension of **each** head?" matched the bare `each`
comparison cue, so a one-paper project took the cross-paper path (per-paper cap, ≥2-paper sufficiency)
and every answer was forced to WEAK. Two guards were added, neither tuned on benchmark labels:
(1) cross-paper handling runs only when the authorised scope holds ≥ 2 ready papers; (2) `each` / `both`
count as comparison cues only next to two named works ("ALBERT and DistilBERT each…") or an explicit
plural ("both papers", "each of the models"). Benchmark intent accuracy is unchanged (7/7, 0 false
positives), so the 13-paper results above are unaffected; regression tests: `tests/rag/query-features.test.ts`.

**Reconsider when** real-user queries show intent misclassification, or a corpus with more exact-identifier questions shows lexical gains.
