# ADR 0011 — Document-level representation + soft document prior (not hard hierarchical routing)

**Context.** Milestone 3: on a fixed BERT question set, MRR fell 0.806 → 0.639 from 1 to 13 papers while Recall@5 stayed 1.0 — a ranking problem. Failure analysis (eval/results/m4/wrong-document-analysis.md) found only 4/20 imperfect rankings were caused by another paper; 16/20 were within-paper (a related section or a number-dense table chunk of the right paper outranks the answer), and the "33 % wrong-document share" was mostly filler below the answer.

**Document representation** (deterministic, no LLM): `Paper: <title>\n\nAbstract: <abstract>`. Document ranking for the 38 single-paper questions (Gemini):
| representation | doc R@1 | doc R@3 | doc MRR |
|---|---|---|---|
| title | 0.868 | 0.974 | 0.924 |
| **title + abstract** | **0.974** | **1.000** | **0.987** |
| title + abstract + headings | 0.974 | 1.000 | 0.987 |
| max chunk similarity (no doc vector) | 0.947 | 1.000 | 0.974 |
(Local bge-base: title+abstract only 0.658 R@1 — the document layer depends on the embedding model.)

**Chunk ranking, 13 papers, 45 questions (dev-selected; test split in parentheses):**
| strategy | MRR | R@1 | R@5 | R@10 | nDCG@10 | wrong-doc@5 |
|---|---|---|---|---|---|---|
| dense (M3) | 0.685 (0.692) | 0.452 | 0.898 | **0.943** | 0.684 | 0.080 |
| hard top-1 document | 0.711 (0.705) | 0.496 | 0.841 | 0.863 | 0.656 | 0.022 |
| hard top-3 documents | 0.700 (0.718) | 0.474 | 0.898 | 0.937 | 0.692 | 0.058 |
| **soft prior β=2 (selected on dev)** | **0.713 (0.718)** | **0.496** | 0.898 | 0.920 | 0.687 | **0.022** |
| soft rank-combination w=2 | 0.712 (0.718) | 0.496 | 0.909 | 0.937 | 0.701 | 0.049 |
Scaling (fixed BERT set, MRR): 1 paper 0.806 → 13 papers **0.806** with the prior (dense: 0.639); wrong-doc@5 0.333 → 0.067.

**Decision.** Store one document vector per paper (`documents.doc_embedding`, computed at ingestion through the owner-scoped cache — 1 extra embedding per paper). For single-paper intent, re-rank the dense top-50 with `norm(chunk) + 2·norm(document)` (min-max per query). Hard document filters are **not** used: top-1 routing loses recall (R@5 0.898 → 0.841) when routing is wrong. If document vectors are missing or the call fails, ranking degrades to plain dense.

**Trade-offs.** −0.006…−0.023 R@10 at 13 papers; the prior can hurt when a question's evidence sits in a paper other than the one it names (W03). Gains are concentrated in factual/paraphrase/adversarial questions; identifier/numeric/methodology are unchanged.

**Coverage rule (Milestone 4 review, 2026-12-06).** The prior is applied only with *full coverage*: every
paper among the dense candidates must have a document vector from the query's embedding model and the
current representation version (`docrep-title-abstract-v1`). Otherwise the dense order is used unchanged
and the trace reports `documentPrior = incomplete-coverage` (also `single-document`, `unavailable`,
`error`). Before this rule, a paper indexed before Milestone 4 (no vector yet) was implicitly given the
lowest document score and could be buried in mixed workspaces. Missing vectors are never generated at query
time; reprocessing a paper adds its vector. On the benchmark every paper has a vector, so the measured
results are unchanged.

**Reconsider when** a larger benchmark shows the R@10 cost matters, or a passage-level reranker makes the prior redundant.
