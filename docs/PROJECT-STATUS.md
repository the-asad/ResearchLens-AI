# ResearchLens AI — project status (resume here)

_Last updated: December 2026, at the M5E product checkpoint._
Read this first in a new session; details live in the linked ADRs and `docs/RAG.md`.

## Where things stand

| milestone | state | notes |
|---|---|---|
| M1–M2 | done | auth, projects, private PDF storage with RLS, provider gateway (Gemini → fallback → Groq), text RAG with validated citations |
| M3 | done | 13-paper benchmark and evaluation lab; Docling worker (tables, figure crops, OCR with confidence gate); research notes |
| M4 | done (merged to `main`) | persistent owner-scoped embedding cache, dense-first intent-routed ranking, document vectors |
| M5A | done | Claimcheck-v1 benchmark (115 claims, frozen train/dev/test split, provisional labels) |
| M5B | done | provider reliability: stage deadlines, per-model timeouts, circuit breaker, single-flight; benchmark isolation |
| M5C | done | claim engine: taxonomy, numeric layer, safe decomposition, evidence contract, matrix, deterministic verdicts; RAG stages refactor (Research Chat byte-identical) |
| M5D | done | retrieval / reranking / stance / NLI evaluation on train+dev (ADR 0015) |
| M5E | done — **current stable product** | Verify Claim (`/verify`) live and validated (ADR 0016) |
| M5F | **waiting** | needs the real second human annotation (`annotator2.csv`) |
| M5G | deferred | final evaluation, hardening, closure |

Benchmark state: Claimcheck-v1 dataset sha256 `b98795a4…`, split `e11e2bdc…`, adjudications `37517e5f…`.
**TEST has never been opened** (no `eval/results/m5/claimcheck-test-access.log`). Labels are provisional.
The dataset, its labels and the per-claim results are withheld from this repository until annotation is complete.

## Production architecture

**Ingestion (papers and notes)**
PDF / note → pdf.js text extraction (phase 1, in-process) → structure-aware chunks (section → paragraph →
sentence, "Paper / Section" header) → `gemini-embedding-2` (768-d) through the owner-scoped content-addressed
cache (L1 memory + L2 `public.embedding_cache`) → Postgres + pgvector (HNSW) with RLS. Phase 2 (Docling
worker + index worker) adds structured tables, captioned figure crops and OCR for pages without text.
Each paper also gets a title + abstract document vector.

**Research Chat**
question → scope check (RLS) → query embedding (cached per owner) → dense retrieval → document-aware
ranking (single-paper prior / per-paper cap for multi-paper questions; lexical only as a fallback) →
LLM relevance grader (sufficiency judge) → neighbour expansion → grounded answer with structured `[E#]`
citations → citation and number validation → answer or abstention.

**Verify Claim** (ADR 0016)
claim → opinion pre-check (NOT_VERIFIABLE) → safe rule-based decomposition → per atom: retrieval through
the same stages → de-duplication → provenance validation → batched structured stance classification,
**Groq first (the measured configuration), Gemini fallback** → contract enforcement (closed labels,
verbatim quote, provenance from retrieval) → numeric audit (rules, never decides) → one-paper-one-position
evidence matrix → deterministic verdict rules (provisional thresholds) → cited deterministic explanation.
Any stance assessment lost to a provider outage → UNAVAILABLE. Claim reranker interface present, **off**.

## Measured decisions worth remembering
- **Gemini embeddings** over open models: MRR 0.685 / R@5 0.898 vs ≈ 0.42 MRR for bge-base / e5-base (ADR 0003).
- **pgvector in Supabase**, not a vector DB: one authorization model (RLS), atomic chunk replacement,
  tiny scale (ADR 0001).
- **Dense-first, not equal-weight hybrid RRF**: RRF ranked worse than dense alone (ADR 0005, 0011).
- **Document-aware ranking** fixed multi-paper degradation (BERT set MRR 0.639 → 0.806, wrong-doc@5 halved) (ADR 0011/0012).
- **Owner-scoped persistent embedding cache**: 89.7 % of M4 vectors avoided; repeated questions cost 0 embeddings (ADR 0010).
- **LLM grader kept for Research Chat**; local cross-encoders hurt Research Chat R@5 (ADR 0006).
- **Provider reliability** (ADR 0013): worst case went from ≈ 420 s to ≈ 45 s per AI stage.
- **Claim reranking** (ADR 0015): cross-encoder raises claim retrieval dev R@5 0.43 → 0.74 / 0.83, but 14–28 s/query
  on CPU → interface only, off.
- **Local NLI rejected** for stance (contradiction recall ≤ 0.10; 0.40 false support on whole passages).
- **Structured LLM stance** is the only measured classifier that detects contradictions (dev S/X F1 0.84, contradiction recall 0.90) — leading, not frozen.
- **One paper = one position**; support + contradiction across papers → MIXED_EVIDENCE, never collapsed.
- **Deterministic explanation** for Verify Claim: no extra LLM call, nothing invented.

## Live validation of Verify Claim (functional, not an accuracy metric)
3 claims + 1 cached repeat on the indexed Transformer paper: expected verdicts, 6.4–7.4 s cold, 3.6 s cached,
Groq with no fallback. One bug found and fixed (numeric warning on undecided passages).

## Deferred work (do not lose)
- **Second human annotation** — package ready; it stays private.
- **Agreement and adjudication** (pre-adjudication agreement recorded first; protocol in `docs/eval/claimcheck-protocol.md`).
- **Final thresholds and calibration**, **final stance-model selection** (train/dev only, on Claimcheck v1.1).
- **P009 / numeric tolerance policy** — decide before adjudicating numeric claims.
- **Claimcheck TEST** — open exactly once, after every decision is frozen.
- **M5G** — final evaluation, hardening, documentation closure.
- **Faster claim reranker** (hosting or smaller model) before it can be interactive.
- **Weak quote quality** (context-free number runs accepted as quotes; no data-justified rule yet).
- **Live multi-paper Verify Claim validation** (only deterministic fixtures so far; one paper indexed).
- **RLS recheck**: run `npm run test:rls` against the production database.

## How to run
See `docs/DEVELOPMENT.md`. App: `npm run dev` → http://localhost:3000. Workers (only for ingestion /
reprocessing): the Docling worker and `scripts/index-worker.mts`.
