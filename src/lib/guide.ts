import "server-only";
import { cache } from "react";
import { passageCount } from "@/lib/document-view";
import { getWorkspace } from "@/lib/workspace";
import { createClient } from "@/lib/supabase/server";
import type { ClaimExample, Guide, MapData, Passage, QuestionExample } from "@/lib/guide-types";

/*
 * Examples and evidence maps for the workspace. Everything is read from the reader's own stored passages
 * (row-level security applies) and nothing is sent to an AI service. An example is offered only when the
 * passage that answers it is found in the index at this moment, so a page number here is always a real one.
 */

type Row = { document_id: string; page_start: number | null; page_end: number | null; section_title: string | null; content_type: string; content: string };

/** Papers we know good questions for. The patterns are facts to look for, never text to show. */
const FACTS = {
  heads: /In this work we employ h = 8 parallel attention layers, or heads\./,
  table: /N = 6 \| d_?model = 512 \| d_?ff = 2048 \| h = 8/,
  optimizer: /We used the Adam optimizer (\[\d+\] )?with β_?1 = 0\.9, β_?2 = 0\.98/,
  schedule: /This corresponds to increasing the learning rate linearly for the first warmup_?steps training steps, and decreasing it thereafter/,
  multihead: /MultiHead\(Q, ?K, ?V ?\) = Concat\(head_?1, ?\.\.\., ?head_?h\) ?W ?O/,
  hardware: /We trained our models on one machine with 8 NVIDIA P100 GPUs\./,
  layers: /The encoder is composed of a stack of N = 6 identical layers\./,
};
type Fact = keyof typeof FACTS;
const TITLE = /^attention is all you need$/i;

const QUESTIONS: { fact: Fact; question: string }[] = [
  { fact: "heads", question: "How many attention heads does the base Transformer use?" },
  { fact: "optimizer", question: "What optimizer does the Transformer use?" },
  { fact: "schedule", question: "What learning-rate schedule is used?" },
  { fact: "hardware", question: "What hardware was used to train the model?" },
  { fact: "multihead", question: "How is multi-head attention calculated?" },
];
/** Where a stored passage runs over a page break, the page its sentence is printed on (checked in the PDF). */
const PRINTED: Partial<Record<Fact, number>> = { heads: 5 };

const SUB = "₀₁₂₃₄₅₆₇₈₉";
/** Undo the marks text extraction leaves for subscripts. The words are not changed. */
const tidy = (s: string) => s.replace(/_(\d)/g, (_, d: string) => SUB[Number(d)]).replace(/(warmup)_(steps)/g, "$1\u00a0$2").replace(/_/g, "").replace(/ \)/g, ")").replace(/\) ?W ?O$/, ")Wᴼ");

export const getGuides = cache(async (): Promise<Record<string, Guide>> => {
  const known = ((await getWorkspace()) ?? []).flatMap((p) => p.documents.filter((d) => d.status === "ready" && TITLE.test((d.title ?? "").trim())).map((d) => ({ project: p.id, id: d.id, title: d.title! })));
  if (!known.length) return {};
  const supabase = await createClient();
  const { data } = await supabase.from("document_chunks").select("document_id, page_start, page_end, section_title, content_type, content").in("document_id", known.map((d) => d.id)).neq("section_kind", "references").limit(1000);
  const rows = (data ?? []) as Row[];
  const guides: Record<string, Guide> = {};
  for (const doc of known) {
    if (guides[doc.project]) continue;
    const mine = rows.filter((r) => r.document_id === doc.id).map((r) => ({ ...r, content: r.content.replace(/\s+/g, " ") }));
    const found: Partial<Record<Fact, Passage>> = {};
    for (const [fact, pattern] of Object.entries(FACTS) as [Fact, RegExp][]) {
      for (const r of mine) {
        const m = r.page_start != null && pattern.exec(r.content);
        if (!m) continue;
        const printed = PRINTED[fact];
        const exact = printed && printed >= r.page_start! && printed <= (r.page_end ?? r.page_start!) ? printed : null;
        found[fact] = { documentId: doc.id, title: doc.title, page: exact ?? r.page_start!, to: exact ?? r.page_end ?? r.page_start!, section: r.content_type === "table" ? (/^Table \d+/.exec(r.section_title ?? "")?.[0] ?? r.section_title) : r.section_title, type: r.content_type, quote: tidy(m[0]) };
        break;
      }
    }
    const questions: QuestionExample[] = QUESTIONS.flatMap((q) => (found[q.fact] ? [{ question: q.question, passage: found[q.fact]! }] : []));
    const claims: ClaimExample[] = [];
    if (found.heads) claims.push({ claim: "The base Transformer model uses 8 attention heads.", says: "agrees", passage: found.heads });
    if (found.hardware) claims.push({ claim: "The Transformer was trained on 32 GPUs.", says: "differs", passage: found.hardware });
    const silent = mine.length > 0 && !mine.some((r) => /speech/i.test(r.content));
    if (silent) claims.push({ claim: "The Transformer was evaluated on speech recognition.", says: "silent", passage: null });
    guides[doc.project] = {
      questions,
      claims,
      absent: silent ? "How well does the Transformer recognise speech?" : null,
      demo: found.heads && found.table ? { own: true, e1: found.heads, e2: found.table, others: [found.optimizer, found.hardware, found.layers].filter((x): x is Passage => !!x) } : null,
    };
  }
  return guides;
});

/** Where each document's passages sit, page by page. Left out unless every stored passage is accounted for. */
export const getEvidenceMaps = cache(async (): Promise<Record<string, MapData>> => {
  const docs = ((await getWorkspace()) ?? []).flatMap((p) => p.documents).filter((d) => d.status === "ready" && d.page_count);
  if (!docs.length) return {};
  const supabase = await createClient();
  const { data } = await supabase.from("document_chunks").select("document_id, page_start, content_type").in("document_id", docs.map((d) => d.id)).order("page_start").limit(5000);
  const maps: Record<string, MapData> = {};
  for (const d of docs) {
    const mine = (data ?? []).filter((r) => r.document_id === d.id && r.page_start != null);
    if (!mine.length || mine.length !== passageCount(d.processing_metadata)) continue;
    const pages: string[][] = Array.from({ length: d.page_count! }, () => []);
    for (const r of mine) pages[Math.min(Math.max(r.page_start!, 1), d.page_count!) - 1].push(r.content_type);
    maps[d.id] = pages;
  }
  return maps;
});
