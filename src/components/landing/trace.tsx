"use client";

import { useRef, useState } from "react";
import { Connector } from "@/components/connector";
import { HeadsQuote, Lines, Sheet } from "./parts";

const LINKS = [
  { id: "answer", label: "Answer", value: "8 parallel attention heads" },
  { id: "evidence", label: "Evidence", value: "E1" },
  { id: "paper", label: "Paper", value: "Attention Is All You Need" },
  { id: "page", label: "Page", value: "5" },
  { id: "section", label: "Section", value: "3.2.2 Multi-Head Attention" },
  { id: "passage", label: "Sentence", value: "The highlighted one" },
];
/** Where each link lives on the page; the first two resolve to the sentence itself. */
const TARGET: Record<string, string> = { answer: "passage", evidence: "passage", passage: "passage", paper: "paper", page: "page", section: "section" };

export function Trace() {
  const root = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState("evidence");
  return (
    <section id="trace" className="trace-scene" data-scene aria-labelledby="trace-title">
      <div ref={root} className="wrap trace-grid" data-on={TARGET[on]}>
        <div>
          <h2 id="trace-title">Every answer has somewhere to go back to.</h2>
          <p className="lede">Choose a link in the chain to see where it is on the page.</p>
          <ol className="chain" data-progress>
            {LINKS.map((l, i) => (
              <li key={l.id} style={{ "--i": i } as React.CSSProperties}>
                <button type="button" aria-pressed={on === l.id} data-c={`link-${l.id}`} onClick={() => setOn(l.id)} onFocus={() => setOn(l.id)} onPointerEnter={(e) => e.pointerType === "mouse" && setOn(l.id)}>
                  <span className="quiet">{l.label}</span>
                  <span>{l.id === "evidence" ? <span className="chip">E1</span> : l.value}</span>
                </button>
              </li>
            ))}
          </ol>
        </div>
        <Sheet className="trace-sheet s4" page="5">
          <p className="paper-h"><span data-part="section">3.2.2&ensp;Multi-Head Attention</span></p>
          <Lines w={[100, 96, 99, 55]} />
          <p className="paper-p"><mark data-part="passage"><HeadsQuote /></mark></p>
          <Lines w={[97, 100, 93, 99, 100, 36]} />
          <span className="hand" aria-hidden>check page 5</span>
        </Sheet>
        <Connector root={root} from={`[data-c="link-${on}"]`} to={`[data-part="${TARGET[on]}"]`} drawKey={on} />
      </div>
    </section>
  );
}
