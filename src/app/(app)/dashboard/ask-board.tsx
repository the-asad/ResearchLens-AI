"use client";

import { useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { DraftLink } from "@/components/app/draft-link";
import { EvidenceType } from "@/components/app/evidence-type";
import { OPENERS, pageText, pageWord, type QuestionExample } from "@/lib/guide-types";

/** What can be typed into Research Chat. Pointing at a question shows the stored passage that bears on it. */
export function AskBoard({ projectId, projectName, questions }: { projectId: string; projectName: string; questions: QuestionExample[] }) {
  const [at, setAt] = useState(0);
  const known = questions.length > 0;
  const p = known ? questions[at].passage : null;
  return (
    <section className="desk-section" aria-labelledby="ask-title">
      <div className="desk-head"><div><h2 id="ask-title" className="desk-title">Ask your research</h2><p>Start with a question. ResearchLens searches the evidence in your project before answering.</p></div></div>
      <div className="ask-board" data-scene data-known={known}>
        <ul>
          {(known ? questions.map((q) => q.question) : OPENERS).map((q, i) => (
            <li key={q} data-on={known && i === at} onPointerEnter={(e) => e.pointerType === "mouse" && setAt(i)} onFocus={() => setAt(i)}>
              <DraftLink kind="chat" text={q} projectId={projectId}><span>{q}</span>{known && <em>p. {pageText(questions[i].passage)}</em>}<ArrowUpRight className="size-4" aria-hidden /></DraftLink>
            </li>
          ))}
        </ul>
        {p && (
          <div className="ask-peek" aria-hidden>
            <span className="paper ask-peek-under" />
            <div className="paper ask-peek-top">
              <p className="ask-peek-title">{p.title}</p>
              <p className="ask-peek-sec">{p.section}</p>
              <div className="ask-peek-quotes">{questions.map((q, i) => <p key={q.question} data-on={i === at}><span className="hl">{q.passage.quote}</span></p>)}</div>
              <footer><EvidenceType type={p.type} /><span>{pageWord(p)}</span></footer>
            </div>
          </div>
        )}
      </div>
      <p className="desk-note">{known ? `These passages were found in ${projectName} just now. Choosing a question writes it in Research Chat; you send it.` : `These suit most papers. Choosing one writes it in Research Chat for ${projectName}; you send it.`}</p>
    </section>
  );
}
