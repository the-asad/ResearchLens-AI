"use client";

import { useRef, useState } from "react";
import { Stories } from "@/components/app/lessons/story";
import { Connector } from "@/components/connector";
import { BaseRow, HeadsQuote, Lines, Sheet } from "./parts";

type Id = "E1" | "E2";
const EVIDENCE: Record<Id, { passage: string; page: string; section: string; type: string }> = {
  E1: { passage: "8 parallel attention layers, or heads", page: "5", section: "3.2.2 Multi-Head Attention", type: "Text passage" },
  E2: { passage: "Table 3, base model row", page: "9", section: "Table 3", type: "Table row" },
};

/**
 * Research Chat in one scene. While the reader scrolls: the question, the two passages, only then the answer,
 * and last the page behind it. After that a citation lights its passage, page and sentence on request.
 */
export function Ask() {
  const root = useRef<HTMLDivElement>(null);
  const [id, setId] = useState<Id>("E1");
  const [lit, setLit] = useState(false);
  const [run, setRun] = useState(0);
  const show = (next: Id) => {
    if (next !== id) {
      setId(next);
      setRun((n) => n + 1);
    }
    setLit(true);
  };
  const bind = (e: Id) => ({
    onPointerEnter: (ev: React.PointerEvent) => ev.pointerType === "mouse" && show(e),
    onPointerLeave: () => setLit(false),
    onFocus: () => show(e),
    onBlur: () => setLit(false),
    onClick: () => show(e),
    "aria-pressed": id === e,
  });
  const ev = EVIDENCE[id];
  return (
    <section id="ask" className="ask" aria-labelledby="ask-title">
      <Stories />
      <div className="ask-track" data-story data-hold>
        <div className="ask-pin">
          <div ref={root} className="wrap ask-grid" data-lit={lit} data-id={id}>
            <div className="ask-left">
              <h2 id="ask-title">Ask your papers, not the internet.</h2>
              <p className="lede">Passages are found first. The answer is written from them, and each citation opens its page.</p>
              <p className="ask-q slab" data-at="0"><span className="quiet">Question</span>How many attention heads does the base Transformer use?</p>
              <ul className="passages" aria-label="Passages found in this project">
                {(Object.keys(EVIDENCE) as Id[]).map((e, i) => (
                  <li key={e} data-at={i + 1}>
                    <button type="button" data-c={`passage-${e}`} data-on-id={id === e} data-type={e === "E1" ? "text" : "table"} {...bind(e)}>
                      <span className="chip">{e}</span><span>{EVIDENCE[e].passage}</span><span className="quiet">Page {EVIDENCE[e].page}</span>
                    </button>
                  </li>
                ))}
              </ul>
              <div className="ask-a glass" data-at="3">
                <p>
                  The base Transformer uses 8 parallel attention heads.{" "}
                  {(Object.keys(EVIDENCE) as Id[]).map((e) => (
                    <button key={e} type="button" className="chip big" data-on-id={id === e} aria-label={`Citation ${e}: show page ${EVIDENCE[e].page}`} {...bind(e)}>{e}</button>
                  ))}
                </p>
                <p className="quiet">Written only from the two passages above, not from the model’s memory.</p>
              </div>
            </div>
            <div className="pages">
              <Sheet className="page-e2" page="9">
                <p className="paper-cap">Table 3: Variations on the Transformer architecture (excerpt)</p>
                <div data-c="target-E2"><BaseRow /></div>
                <Lines w={[100, 96, 100, 90, 97, 100, 84]} />
                <span className="hand" aria-hidden>check page 5</span>
              </Sheet>
              <Sheet className="page-e1" page="5">
                <p className="paper-h" data-part="section">3.2.2&ensp;Multi-Head Attention</p>
                <Lines w={[100, 95, 98, 60]} />
                <p className="paper-p"><mark data-c="target-E1"><HeadsQuote /></mark></p>
                <Lines w={[100, 92, 99, 96, 48]} />
              </Sheet>
              <dl className="inspector glass" data-at="4">
                <div><dt>Paper</dt><dd>Attention Is All You Need</dd></div>
                <div><dt>Page</dt><dd>{ev.page}</dd></div>
                <div><dt>Section</dt><dd>{ev.section}</dd></div>
                <div><dt>Type</dt><dd>{ev.type}</dd></div>
              </dl>
            </div>
            <Connector root={root} from={`[data-c="passage-${id}"]`} to={`[data-c="target-${id}"]${id === "E2" ? " tbody" : ""}`} drawKey={run} />
          </div>
        </div>
      </div>
    </section>
  );
}
