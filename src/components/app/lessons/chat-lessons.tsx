"use client";

import { useState } from "react";
import { CircleHelp, FolderClosed, Quote as QuoteIcon } from "lucide-react";
import { EvidenceGlyph } from "@/components/app/evidence-type";
import { ADAM, BASE_ROW, HARDWARE, HEADS, INSPECT, LAYERS, NEAR, PAPER } from "./content";
import { backTo, Finale, Lesson, PageSheet, Slip, Stop, Timeline } from "./parts";
import { Stories } from "./story";

const QUESTION = "How many attention heads does the base Transformer use?";
const SILENT = "How well does the Transformer recognise speech?";

/** Research Chat, explained by doing one question by hand. No part of this calls the product's engine. */
export function ChatLessons({ examples, onPick }: { examples: string[]; onPick: (question: string) => void }) {
  const pick = (q: string) => {
    onPick(q);
    backTo("question");
  };
  return (
    <>
      <Answered />
      <NotAnswered />
      <Inspector />
      <Lesson id="why-answer" title="Why this answer?" lead="Seven things happen, always in this order. Each one can stop the next." note={null} className="lesson-split">
        <Timeline steps={[
          { name: "Question received", text: "Your question is taken with the project and the papers you chose.", show: <p className="ls-say">{QUESTION}</p> },
          { name: "Project scoped", text: "Only those papers can be searched. Your other projects stay closed.", show: <p className="ls-folder"><FolderClosed aria-hidden />Transformer reading<small>1 paper</small></p> },
          { name: "Evidence retrieved", text: "The passages closest to the question are gathered from those papers.", show: <ul className="ls-strips" aria-hidden>{[88, 100, 74, 92, 64].map((w) => <li key={w} style={{ width: `${w}%` }} />)}</ul> },
          { name: "Evidence selected", text: "Each passage is graded for relevance. A fixed rule then decides if there is enough. If not, everything stops here.", show: <ul className="ls-strips" aria-hidden>{[88, 100, 74, 92, 64].map((w, i) => <li key={w} data-kept={i < 2} style={{ width: `${w}%` }} />)}</ul> },
          { name: "Provenance attached", text: "Every kept passage carries its paper, page, section and type.", show: <Slip q={HEADS} id="E1" /> },
          { name: "Answer composed from evidence", text: "The answer is written from those passages and nothing else.", show: <p className="ls-say">The base model uses 8 parallel attention heads.</p> },
          { name: "Citations checked and attached", text: "Each sentence must point to a passage it was given. A sentence that does not is removed.", show: <p className="ls-cited"><span className="eid" data-on="true">E1</span><i aria-hidden /><b>Page 5</b></p> },
        ]} />
      </Lesson>
      <Finale title="Ask your papers, not the internet." text="Choose a question, or write your own. Nothing is sent until you press Ask." chips={examples.slice(0, 3)} onPick={pick} action="Ask a question" fieldId="question" />
      <Stories />
    </>
  );
}

function Answered() {
  return (
    <Lesson id="after-ask" title="What happens after you ask?" lead="Scroll through one question. The evidence always comes before the answer." >
      <div className="hold" data-story data-hold>
        <div className="held chat-held">
          <span className="ls-rail" aria-hidden><i data-line /></span>
          <ol>
          <li data-at={0}>
            <div className="held-cap"><h3>Question</h3><p>You ask in your own words.</p></div>
            <div className="held-piece p-question glass-warm"><p>{QUESTION}</p><span><FolderClosed aria-hidden />Transformer reading</span></div>
          </li>
          <li data-at={1}>
            <div className="held-cap"><h3>Your project is searched</h3><p>Only the papers you put there.</p></div>
            <div className="held-piece p-paper paper"><p>{PAPER}</p>{[100, 92, 97, 100, 88, 95, 60].map((w, i) => <i key={i} style={{ width: `${w}%` }} aria-hidden />)}</div>
          </li>
          <li data-at={2}>
            <div className="held-cap"><h3>Passages come out of it</h3><p>Each keeps its page and section.</p></div>
            <div className="held-piece p-pool">
              <div className="pool-1"><Slip q={HEADS} id="E1" /></div>
              <div className="pool-2"><Slip q={BASE_ROW} id="E2" /></div>
              {[LAYERS, ADAM, HARDWARE].map((q, i) => <div key={q.id} className={`pool-x pool-${i + 3}`}><Slip q={q} /></div>)}
            </div>
          </li>
          <li data-at={3}>
            <div className="held-cap"><h3>The ones that fit come forward</h3><p>The others step back.</p></div>
          </li>
          <li data-at={4}>
            <div className="held-cap"><h3>Only then, the answer</h3><p>It is written from E1 and E2.</p></div>
            <div className="held-piece p-answer glass-warm">
              <p>The base model uses 8 parallel attention heads.</p>
              <span className="p-chips"><span className="eid">E1</span><span className="eid">E2</span></span>
            </div>
            <svg className="held-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden><path d="M46.500 18H49.500V20H53" /><path d="M46.500 62H49.500V24H53" /></svg>
          </li>
          <li data-at={5}>
            <div className="held-cap"><h3>Each mark opens its page</h3><p>E1 leads to page 5, with the sentence marked.</p></div>
            <div className="held-piece p-page"><PageSheet q={HEADS} /></div>
          </li>
          </ol>
        </div>
      </div>
    </Lesson>
  );
}

function NotAnswered() {
  return (
    <Lesson id="no-answer" title="And when your papers do not contain the answer?" lead="The same search runs. Then it stops, and you are told why." className="lesson-stop">
      <Stop
        steps={[
          { name: "Question", text: SILENT },
          { name: "Project searched", text: "Every page of the paper you chose." },
          { name: "Candidate passages inspected", text: "These come closest. None of them says how well it recognises speech." },
          { name: "No sufficient supporting evidence", text: "There is nothing here that an answer could rest on." },
        ]}
        near={NEAR}
        end={<div className="ls-insufficient"><CircleHelp strokeWidth={1.5} aria-hidden /><div><h3>Insufficient evidence</h3><p>Your papers do not answer this question.</p></div></div>}
        blank="No answer is written"
        closing="ResearchLens stops here instead of filling the gap from model memory."
      />
    </Lesson>
  );
}

function Inspector() {
  const [i, setI] = useState(0);
  const now = INSPECT[i];
  return (
    <Lesson id="inspect" title="See exactly what the answer used" lead="Four passages were kept for this question. Choose one to see where it stands in the paper.">
      <div className="ls-inspect">
        <div className="ls-inspect-side">
          <p className="ls-inspect-a">The base model uses 8 parallel attention heads. <span className="eid" data-on={i === 0}>E1</span> <span className="eid" data-on={i === 1}>E2</span></p>
          <ul>
            {INSPECT.map((e, n) => (
              <li key={e.id}>
                <button type="button" aria-pressed={n === i} onClick={() => setI(n)} data-type={e.type}>
                  <span className="ls-pick-top"><span className="eid" data-on={n === i}>{e.id}</span><b>{e.cited ? "Cited" : "Not cited"}</b><span>Page {e.page}</span></span>
                  <span className="ls-pick-q">{e.type === "table" ? "N = 6, h = 8, BLEU 25.8" : e.quote}</span>
                  <span className="ls-pick-type"><EvidenceGlyph type={e.type} />{e.type === "table" ? "Table 3, base row" : e.heading}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
        <div className="ls-inspect-page">
          <div key={now.id} className="ls-turn"><PageSheet q={now} /></div>
          <p className="ls-inspect-why glass-warm" role="status"><QuoteIcon aria-hidden /><span><b>{now.id}, page {now.page}.</b> {now.why}</span></p>
        </div>
      </div>
    </Lesson>
  );
}
