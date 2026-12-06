# Retrieval intelligence — concepts behind Milestone 4

A technical companion to the measurements in `eval/results/m4/` and ADRs 0010–0012. Numbers are from
the 13-paper benchmark (45 answerable questions) with gemini-embedding-2.

## Recall@K, MRR, nDCG — and why "high Recall@5, lower MRR" means a ranking problem
- **Recall@K** here = share of a question's required evidence groups that appear in the top K. It
  asks *is the evidence anywhere near the top?* It ignores order inside the K.
- **MRR** (mean reciprocal rank) = mean of 1/rank of the first relevant passage. Rank 1 → 1.0, rank 2
  → 0.5. It asks *how quickly does the first good passage appear?*
- **nDCG@K** rewards every relevant passage, discounted by log2(rank+1), normalised by the ideal
  ordering. It sits between the two: graded by position, counting all relevant items.
- On the BERT question set, Recall@5 stayed 1.0 from 1 to 13 papers while MRR fell 0.806 → 0.639:
  the evidence was always retrieved, just pushed down. That localises the problem to **ranking**,
  not to embedding recall — a different fix (re-ordering, finer units) than a recall problem
  (better embeddings, more candidates).
- Beware "wrong-document share in the top 5": a single-fact question has one or two relevant
  passages, so ranks 2–5 are filler by construction. The failure analysis showed most of that
  33 % was filler *below* the answer; only 4/20 ranking failures were caused by another paper.

## Bi-encoders and embedding-space compatibility
- A bi-encoder embeds query and passage **separately** into one vector space; relevance =
  cosine similarity. Fast (passages are embedded once, offline) but the query never "sees" the
  passage, so fine distinctions (which of two similar sections states the number) are hard.
- Vectors are only comparable **within one model and configuration**. Different models, output
  dimensions, task types (query vs document) or input templates produce different spaces. That is
  why the cache key includes all of them, why `match_*` functions filter on `embedding_model`, and
  why a Gemini query vector is never compared with BGE document vectors.

## Document-level vs passage-level retrieval; hierarchical retrieval
- **Passage-level**: rank all chunks globally. Precise units, but siblings compete on equal terms.
- **Document-level**: rank whole papers using one vector per paper (here `title + abstract`).
  Measured document R@1 = 0.974 — papers are easy to tell apart even when their passages are not.
- **Hierarchical** retrieval routes first (pick documents) then searches inside them. A **hard**
  filter loses recall whenever routing is wrong (top-1 routing: R@5 0.898 → 0.841). A **soft prior**
  keeps every passage rankable and only shifts scores: `norm(chunk) + β·norm(document)` with
  per-query min-max normalisation (raw cosines of two different representations are not on the same
  scale). β = 2 was chosen on the dev split only. Result: MRR 0.685 → 0.713, BERT-set MRR stable at
  0.806 from 1 to 13 papers.

## Parent-child retrieval
- Small **children** (~120 tokens) match the query precisely; their larger **parent** (a section
  chunk) is what the generator reads. One embedding per child; parents that already fit in one child
  reuse their own vector (no duplicate embedding).
- `max(child, parent)` scores a parent by the best of its own vector and its children's — precision
  from children without losing parent-level matches. On 5 papers with Gemini: MRR 0.754 → 0.860,
  R@1 0.565 → 0.739, Recall@5 unchanged (0.978); pure child→parent lost Recall@5 (0.826).
- Why it works here: the dominant failure was *within-paper* — a related section of the right paper
  outranking the passage with the answer. Smaller units make the answer-bearing sentence dominate
  its unit's vector.
- Cost: ~3× embeddings per paper — significant under a free daily embedding quota.

## Lexical augmentation, MMR and diversification
- **Lexical augmentation** adds keyword-matched passages that dense search missed into the
  candidate set (as opposed to fusing rankings). Measured: 450 added, 1 relevant — dense already
  covered the evidence, so the added candidates were almost all noise.
- **MMR** (maximal marginal relevance) picks the next passage by `λ·relevance − (1−λ)·max similarity
  to already-picked passages`, trading relevance for novelty. It hurt here (similar passages of one
  paper are often all relevant).
- **Per-document caps / round-robin** force source diversity. They help comparison questions
  (R@5 0.631 → 0.702, papers in the top 5: 2.1 → 3.0) and badly hurt single-paper questions
  (R@5 0.947 → 0.763) — so they are applied only when the query's intent is multi-paper.

## Reranking
- A **cross-encoder** reads query and passage *together* — far more precise than a bi-encoder, but
  one forward pass per (query, passage) pair, so it only re-orders a short list.
- Measured: small MS-MARCO cross-encoders hurt on scientific text; bge-reranker-v2-m3 helps top-1
  but costs ~23 s/query on this CPU. An **LLM grader** is also a reranker — expensive in quota.

## Persistent embedding caching
- Embeddings of unchanged text are deterministic artefacts: cache them content-addressed (hash of
  text + every parameter that affects the vector) in a durable store, so restarts, re-runs,
  re-processing and new ranking experiments cost 0 provider calls. In this milestone 6,165 Gemini
  vectors were requested by experiments and 632 were actually embedded (≈ 90 % avoided).
- Scope caches by tenant: a shared cache's hit/miss behaviour can reveal that someone else holds the
  same text.

## Local vs cloud models — decided by benchmarks, not preference
- gemini-embedding-2 beat every free local model on retrieval (MRR 0.685 vs ≤ 0.418) and on
  document routing (0.974 vs 0.658 R@1). Local models remained valuable for **screening** (choosing
  which configuration deserves scarce cloud quota) and for zero-cost relative comparisons.
