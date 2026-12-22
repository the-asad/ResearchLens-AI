"use client";

import { CircleCheck, CircleDashed, CircleEqual, CircleHelp, CircleX, MessageCircleQuestion } from "lucide-react";
import { OPENERS, pageWord, type ClaimExample, type Guide } from "@/lib/guide-types";

/** What the paper itself says about an example claim. These are not results: no verdict has been reached. */
export const SAYS: Record<ClaimExample["says"], { short: string; head: string }> = {
  agrees: { short: "the paper agrees", head: "The paper says the same" },
  differs: { short: "the paper differs", head: "The paper says otherwise" },
  silent: { short: "the paper is silent", head: "The paper does not mention it" },
};

type Pick = (text: string) => void;

/** Questions to start from. Choosing one fills the field; the reader still sends it. */
export function QuestionExamples({ guide, onPick }: { guide?: Guide; onPick: Pick }) {
  const known = guide?.questions.slice(0, 4) ?? [];
  return (
    <section className="starters" aria-labelledby="starters-title">
      <header>
        <h2 id="starters-title">Not sure what to ask?</h2>
        <p>{known.length ? "Try a question from this paper." : "Try a question that suits most papers."} Choosing one fills the field. You decide when to ask.</p>
      </header>
      <ul data-count={known.length + (guide?.absent ? 1 : 0)}>
        {known.length
          ? known.map((q) => <li key={q.question}><button type="button" className="starter" data-tone="ok" onClick={() => onPick(q.question)}><span className="starter-text">{q.question}</span><span className="starter-foot"><CircleCheck aria-hidden />Answer available, {pageWord(q.passage).toLowerCase()}</span></button></li>)
          : OPENERS.map((q) => <li key={q}><button type="button" className="starter" onClick={() => onPick(q)}><span className="starter-text">{q}</span><span className="starter-foot"><MessageCircleQuestion aria-hidden />Suits most papers</span></button></li>)}
        {guide?.absent && <li><button type="button" className="starter" data-tone="none" onClick={() => onPick(guide.absent!)}><span className="starter-text">{guide.absent}</span><span className="starter-foot"><CircleHelp aria-hidden />Evidence may be insufficient</span></button></li>}
      </ul>
    </section>
  );
}

const SHAPES = ["The base model uses 8 attention heads.", "The model was trained on 32 GPUs.", "The method was tested on speech recognition."];
const KIND = {
  agrees: { label: "Supported example", icon: CircleEqual, tone: "ok" },
  differs: { label: "Contradiction example", icon: CircleX, tone: "no" },
  silent: { label: "Insufficient-evidence example", icon: CircleDashed, tone: "none" },
} as const;

/** Claims to start from. Where we have checked the paper, its own words are shown; a verdict never is. */
export function ClaimExamples({ guide, onPick }: { guide?: Guide; onPick: Pick }) {
  const known = guide?.claims ?? [];
  return (
    <section className="starters" aria-labelledby="starters-title">
      <header>
        <h2 id="starters-title">Not sure what to check?</h2>
        <p>{known.length ? "Try a claim about this paper." : "Claims that can be checked look like these."} They are examples, not verdicts. Choosing one fills the field and sends nothing.</p>
      </header>
      <ul data-count={known.length || SHAPES.length}>
        {known.length
          ? known.map((c) => {
              const k = KIND[c.says];
              return (
                <li key={c.claim}>
                  <button type="button" className="starter" data-tone={k.tone} onClick={() => onPick(c.claim)}>
                    <span className="starter-text">{c.claim}</span>
                    <span className="starter-quote">{c.passage ? <>{pageWord(c.passage)}: “{c.passage.quote}”</> : "The paper does not mention it."}</span>
                    <span className="starter-foot"><k.icon aria-hidden />{k.label}</span>
                  </button>
                </li>
              );
            })
          : SHAPES.map((c) => <li key={c}><button type="button" className="starter" onClick={() => onPick(c)}><span className="starter-text">{c}</span><span className="starter-foot"><MessageCircleQuestion aria-hidden />Example claim</span></button></li>)}
      </ul>
    </section>
  );
}
