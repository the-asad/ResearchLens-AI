# Product

<!-- impeccable:product-schema 1 -->

> Status: draft for approval. Facts come from the repository docs and the owner's redesign brief.
> Items marked **(assumed)** have not been confirmed by the owner.

## Platform

web

## Users

- **Primary (assumed):** student researchers, such as postgraduates and final-year students, reading papers for a thesis, survey or literature review, who must cite accurately.
- **Secondary (assumed):** academics checking a statement from a draft, review or talk against papers they hold.
- **Evaluators:** ResearchLens is also assessed as a major project, so reviewers need to see quickly what it does and how it is grounded.

## Product Purpose

ResearchLens turns a person's own research papers into inspectable evidence. They upload papers into a private project, ask questions or test claims, and get answers and verdicts tied to a paper and page. When the papers do not contain enough evidence, it says so instead of guessing.

Success means a person can get from any sentence or verdict to the exact source page, and can trust an abstention.

## Positioning

An evidence system, not a chat wrapper. Models only read passages that were retrieved with their provenance, and a citation that does not point to a retrieved passage is rejected. Claim verdicts come from fixed rules over an evidence matrix in which one paper takes one position.

## Operating Context

- Materials: PDF papers, tables, figure captions, scanned pages, and photos or screenshots of research notes.
- Flow: create a project → upload papers → index → ask in Research Chat or check in Verify Claim → open the cited page.
- Scope: a question or claim searches one project, optionally narrowed to selected papers.

## Capabilities and Constraints

**Available:** private projects; PDF upload and indexing; structured tables; figure captions with the crop kept for display; confidence-gated OCR; research notes; Research Chat with page citations; Verify Claim with an evidence matrix; abstention.

**Limits that copy and visuals must respect:**
- Figure images are not interpreted. Only captions are searchable.
- Handwriting recognition is imperfect, and its accuracy on real notes is untested.
- Verify Claim is a research preview. Its verdict thresholds are not calibrated.
- There is no dedicated multi-paper comparison screen.
- End-to-end claim-verification accuracy has not been measured, so it must not be claimed.

**Fixed terms:** Research Chat, Verify Claim, evidence passage, evidence matrix, project, paper, research note.

**Verdicts:** supported, contradicted, partially supported, mixed evidence, insufficient evidence, not verifiable, unavailable.

**Not part of design work:** RAG, retrieval, embeddings, claim intelligence, provider routing, prompts, Supabase schema, migrations, benchmark data, Claimcheck, thresholds and evaluation results.

## Brand Commitments

- Name: ResearchLens AI.
- Voice: plain, exact and honest about limits.
- Submission slides are planned with indigo `#4F46E5` as the accent.
- Which visual elements must survive the redesign is an open decision, listed in DESIGN.md.

## Evidence on Hand

- Real workspace with one indexed paper: *Attention Is All You Need*, 15 pages, 51 evidence passages.
- Verdict fixtures for all seven outcomes at `/dev/verify-preview` (development only).
- Component evaluations in `docs/` and `eval/results/`.
- **None exist, so never invent:** testimonials, customers, usage numbers, partner logos, accuracy claims.

## Product Principles

1. Evidence before answer: show the source next to the statement.
2. Every citation leads to a page.
3. Abstaining is a result, not an error.
4. Say what is private, and mean it in the data layer.
5. State limits where the decision is made.

## Accessibility & Inclusion

Working target: WCAG 2.2 AA **(assumed)**. Verdicts must never rely on colour alone, and motion must respect the reduced-motion setting.
