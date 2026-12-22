"use client";

import { useState } from "react";
import { ArrowUpRight, Check } from "lucide-react";
import { EvidenceGlyph, evidenceKind } from "@/components/app/evidence-type";
import { pageText, pageWord, type Demo, type Passage } from "@/lib/guide-types";

const QUESTION = "How many attention heads does the base model use?";

/** The real order of work in Research Chat, acted out with two passages. Nothing is sent and no AI runs. */
const STAGES = [
  { name: "Question", text: "You ask in your own words, inside one project." },
  { name: "Search", text: "Every passage stored in that project is a candidate. Nothing outside it is searched." },
  { name: "Retrieve", text: "The passages closest to the question come forward and are graded. The rest stay behind." },
  { name: "Validate", text: "Each kept passage must carry its paper, page, section and source type." },
  { name: "Reason", text: "Is this enough to answer? If it is not, ResearchLens stops here and says so." },
  { name: "Answer", text: "The answer is written from the kept passages, not from general knowledge." },
  { name: "Cite", text: "Citations are checked against the passages. One that points to nothing is removed." },
  { name: "Open the page", text: "Every citation opens the original paper at the page it came from." },
];

export function HowItAnswers({ demo }: { demo: Demo }) {
  const [at, setAt] = useState(2);
  const { e1, e2, others } = demo;
  const slips: { p: Passage; id?: string }[] = [{ p: others[0] ?? e1 }, { p: e1, id: "E1" }, { p: others[1] ?? e2 }, { p: e2, id: "E2" }, { p: others[2] ?? e1 }];
  return (
    <section className="desk-section" aria-labelledby="how-title">
      <div className="desk-head"><div><h2 id="how-title" className="desk-title">How ResearchLens answers</h2><p>Choose a step to see what happens to the evidence.</p></div></div>
      <div className="slab how" data-scene data-step={at}>
        <ol className="how-steps">
          {STAGES.map((s, i) => (
            <li key={s.name} data-past={i < at}>
              <button type="button" aria-current={i === at ? "step" : undefined} onClick={() => setAt(i)}><span className="how-dot" aria-hidden />{s.name}</button>
            </li>
          ))}
        </ol>
        <p className="how-text" aria-live="polite">{STAGES[at].text}</p>
        <div className="how-scene" aria-hidden>
          <div className="how-q"><span>Question</span><p>{QUESTION}</p></div>
          <div className="how-slips">
            {slips.map(({ p, id }, i) => (
              <div key={i} className="paper how-slip" data-hit={!!id}>
                <p>{id && <span className="eid">{id}</span>}<span className="how-words">{p.quote}</span></p>
                {id && <ul><li>{p.title}</li><li>{pageWord(p)}</li><li>{p.section}</li><li><EvidenceGlyph type={p.type} className="size-3.5" />{evidenceKind(p.type).label}</li></ul>}
              </div>
            ))}
          </div>
          <svg className="how-flow" viewBox="0 0 64 300" preserveAspectRatio="none" fill="none"><path pathLength="1" d="M0 96h22c12 0 12 54 24 54h18" /><path pathLength="1" d="M0 210h22c12 0 12-60 24-60h18" /></svg>
          <div className="how-out">
            <div className="how-answer">
              <span className="how-check"><Check className="size-3.5" strokeWidth={3} />Enough evidence</span>
              <p>The base model uses 8 parallel attention heads. <span className="how-cites"><span className="eid" data-on="true">E1</span> <span className="eid" data-on="true">E2</span></span></p>
            </div>
            <div className="paper how-page"><span className="how-page-lines"><i /><i /><i /></span><p><span className="hl">{e1.quote}</span></p><span className="how-page-lines"><i /><i /></span><b>{pageText(e1)}</b></div>
          </div>
        </div>
        <div className="how-foot">
          <p>{demo.own ? "An example using passages from your own paper. The answer was written in advance; no AI runs here." : "An illustration, quoting Attention Is All You Need (Vaswani et al., 2017). It is not from your library."}</p>
          {demo.own && <a href={`/documents/${e1.documentId}/file#page=${e1.page}`} target="_blank" rel="noopener noreferrer" className="page-link">Open page {e1.page}<ArrowUpRight className="size-4" aria-hidden /><span className="sr-only"> of {e1.title} (new tab)</span></a>}
        </div>
      </div>
    </section>
  );
}
