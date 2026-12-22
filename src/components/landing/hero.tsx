"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { Connector } from "@/components/connector";
import { BaseRow, HeadsQuote, Lines, Sheet } from "./parts";

type Spot = "text" | "table" | "note";

const SOURCE: Record<Spot, string> = {
  text: "Page 5, section 3.2.2, text passage",
  table: "Page 9, Table 3, base model row",
  note: "Your note. Handwriting can be misread",
};

/** The opening: one marked sentence on a researcher's desk, already connected to its answer. */
export function Hero() {
  const root = useRef<HTMLDivElement>(null);
  const [spot, setSpot] = useState<Spot>("text");
  const [hot, setHot] = useState(false);
  const bind = (s: Spot) => ({
    onPointerEnter: () => { setSpot(s); setHot(true); },
    onPointerLeave: () => setHot(false),
    onFocus: () => { setSpot(s); setHot(true); },
    onBlur: () => setHot(false),
    onClick: () => { setSpot(s); setHot(true); },
  });
  return (
    <section className="hero" aria-labelledby="hero-title">
      <div className="wrap hero-grid">
        <div className="hero-copy">
          <h1 id="hero-title"><span>Your papers contain the answer.</span> <span>Finding the evidence is the hard part.</span></h1>
          <p>ResearchLens turns papers into evidence you can question, trace and verify. Every answer opens at the page it came from.</p>
          <div className="actions">
            <Link href="/signup" className="btn primary">Start researching</Link>
            <a href="#how" className="btn quiet">See how it works</a>
          </div>
          <Link href="/tour" className="tour-link">Take the product tour</Link>
        </div>

        <div ref={root} className="desk" data-spot={spot} data-hot={hot}>
          <Props />
          <Sheet className="desk-back">
            <p className="paper-title">Attention Is All You Need</p>
            <p className="paper-authors">Ashish Vaswani, Noam Shazeer, Niki Parmar, Jakob Uszkoreit, Llion Jones, Aidan N. Gomez, Łukasz Kaiser, Illia Polosukhin</p>
            <Lines w={[100, 96, 100, 92, 98, 100, 94, 100, 97, 58]} />
          </Sheet>
          <Sheet className="desk-front" page="5">
            <p className="paper-h">3.2.2&ensp;Multi-Head Attention</p>
            <Lines w={[100, 96, 99, 62]} />
            <p className="paper-p">
              <button type="button" className="marked" data-c="sentence" aria-label="In this work we employ h = 8 parallel attention layers, or heads. Show source: page 5, section 3.2.2" {...bind("text")}><span className="ink"><HeadsQuote /></span></button>
            </p>
            <Lines w={[98, 100, 70]} />
            <p className="paper-eq" role="math" aria-label="MultiHead of Q, K, V equals the concatenation of head 1 to head h, times W O">MultiHead(<i>Q</i>, <i>K</i>, <i>V</i>) = Concat(head<sub>1</sub>, …, head<sub>h</sub>)<i>W<sup>O</sup></i></p>
            <Lines w={[100, 95, 100, 88, 97, 40]} />
            <span className="hand hand-margin" aria-hidden>why 8 heads?</span>
          </Sheet>
          <div className="desk-scan sheet" aria-hidden><Lines w={[90, 100, 84, 96, 70, 92, 100, 88, 97, 60]} /></div>
          <div className="desk-cap sheet" aria-hidden><p>Figure 2: Multi-Head Attention</p><span className="page-tab">p. 4</span></div>
          <div className="desk-claim" aria-hidden><p>“It uses 16 heads.”</p><small>Someone says otherwise</small></div>
          <div className="desk-table sheet">
            <p className="paper-cap">Table 3, page 9 (excerpt)</p>
            <BaseRow cell={<button type="button" className="marked cell" aria-label="8 heads in the base model row. Show source: page 9, Table 3" {...bind("table")}><span className="ink">8</span></button>} />
          </div>
          <button type="button" className="hand hand-note" aria-label="Handwritten note: same number in base row. Show source: your note" {...bind("note")}>
            same number in base row
            <svg className="pen pen-arrow" viewBox="0 0 60 54" aria-hidden><path d="M6 4c17 3 33 15 39 41M34 36l11 11 7-14" /></svg>
          </button>
          <span className="hand sticky" aria-hidden>check page 5</span>
          <Pencil />
          <Connector root={root} from='[data-c="sentence"] .ink' to='[data-c="answer"]' route="drop" />
          <div className="answer glass" data-c="answer">
            <p className="answer-q">How many attention heads does the base model use?</p>
            <p className="answer-a">The base model uses 8 parallel attention heads. <span className="chip">E1</span></p>
            <p className="answer-src">{(Object.keys(SOURCE) as Spot[]).map((s) => <span key={s} data-on={s === spot} aria-hidden={s !== spot}>{SOURCE[s]}</span>)}</p>
          </div>
        </div>
      </div>
    </section>
  );
}

/** The desk itself: a notebook corner and an old coffee ring, both behind the papers. */
function Props() {
  return (
    <>
      <svg className="ring-stain" viewBox="0 0 160 160" aria-hidden>
        <path d="M80 12c39 0 68 30 67 68s-31 67-68 66S13 116 13 79c1-30 18-53 43-63" />
        <path d="M84 17c32 2 58 28 58 62 0 35-28 62-62 62-30 0-55-20-61-48" />
      </svg>
      <div className="notebook" aria-hidden>{Array.from({ length: 9 }, (_, i) => <i key={i} />)}</div>
    </>
  );
}

function Pencil() {
  return (
    <svg className="pencil" viewBox="0 0 300 22" aria-hidden>
      <path fill="#e9cfa4" d="M36 2 4 10.2a1 1 0 0 0 0 1.8L36 20z" />
      <path fill="#3a2d26" d="m13 8.4-9 2a.8.8 0 0 0 0 1.5l9 2z" />
      <path fill="#c98f3a" d="M36 2h216v6H33.500z" /><path fill="#b47a2a" d="M33 8h219v7H33z" /><path fill="#93611f" d="M33.500 15H252v5H36z" />
      <path fill="#c9b79f" d="M252 2h20v18h-20z" /><path fill="#a8947b" d="M257 2h3v18h-3zm7 0h3v18h-3z" />
      <path fill="#c98f83" d="M272 2h17a7 7 0 0 1 7 7v4a7 7 0 0 1-7 7h-17z" />
    </svg>
  );
}
