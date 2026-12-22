"use client";

import { useState, type ReactNode } from "react";
import { BaseRow, HeadsQuote, Verdict, type Tone } from "./parts";

type Example = { tone: Tone; verdict: string; claim: string; quote: ReactNode; page: string; section: string; position: string; positionTone: Tone; why: string; shown: ReactNode };

const EXAMPLES: Example[] = [
  {
    tone: "ok", verdict: "Supported", claim: "The base Transformer model uses 8 attention heads.",
    quote: <mark><HeadsQuote /></mark>, page: "5", section: "Section 3.2.2", position: "Supports", positionTone: "ok", why: "The paper states the same number of heads.",
    shown: <div className="shown-table"><p className="paper-cap">Table 3, page 9, says it again</p><BaseRow /></div>,
  },
  {
    tone: "no", verdict: "Contradicted", claim: "The Transformer was trained on 32 GPUs.",
    quote: <>We trained our models on one machine with <mark>8 NVIDIA P100 GPUs</mark>.</>, page: "7", section: "Section 5.2", position: "Contradicts", positionTone: "no", why: "The paper reports 8 GPUs, not 32.",
    shown: <p className="shown-versus"><span><b>32</b>in the claim</span><i>≠</i><span><b>8</b>in the paper</span></p>,
  },
  {
    tone: "wa", verdict: "Insufficient evidence", claim: "The Transformer was tested on speech recognition.",
    quote: "…such as images, audio and video", page: "10", section: "Conclusion", position: "No position", positionTone: "wa", why: "The paper names audio as future work and reports no speech results.",
    shown: <p className="shown-none">No speech result anywhere in this paper</p>,
  },
];

/** Claim, then evidence, then the paper's position, then the verdict. Always in that order. Nothing is sent. */
export function Verify() {
  const [i, setI] = useState(0);
  const c = EXAMPLES[i];
  return (
    <section id="verify" className="verify" aria-labelledby="verify-title">
      <div className="wrap">
        <div className="verify-top">
          <h2 id="verify-title">Don’t just ask what a paper says. Test a claim against it.</h2>
          <p className="lede">Each paper takes one position. The verdict comes after the evidence, never before it.</p>
        </div>
        <div className="bench slab" data-scene>
          <div className="claims" role="group" aria-label="Choose an example">
            {EXAMPLES.map((x, n) => <button key={x.verdict} type="button" aria-pressed={n === i} onClick={() => setI(n)}><Verdict tone={x.tone}>{x.verdict}</Verdict></button>)}
          </div>
          <div className="case" key={i} role="group" aria-label={`Example: ${c.claim}`}>
            <div className="case-left">
              <p className="quiet seq q1">Claim</p>
              <p className="claim seq q1">“{c.claim}”</p>
              <table role="table" className="matrix seq q3">
                <caption className="sr-only">Evidence matrix</caption>
                <thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">Paper</th><th role="columnheader" scope="col">Position</th><th role="columnheader" scope="col">Evidence</th><th role="columnheader" scope="col">Page</th></tr></thead>
                <tbody role="rowgroup"><tr role="row">
                  <td role="cell" data-label="Paper">Attention Is All You Need</td>
                  <td role="cell" data-label="Position"><Verdict tone={c.positionTone}>{c.position}</Verdict></td>
                  <td role="cell" data-label="Evidence">{c.section}</td>
                  <td role="cell" data-label="Page">{c.page}</td>
                </tr></tbody>
              </table>
            </div>
            <div className="exhibit sheet seq q2">
              <p className="sheet-head"><span>Attention Is All You Need</span><span>{c.page}</span></p>
              <p className="quote">{c.quote}</p>
              {c.shown}
            </div>
            <div className="ruling outcome seq q4" data-tone={c.tone} role="status">
              <Verdict tone={c.tone} className="large">{c.verdict}</Verdict>
              <p>{c.why}</p>
            </div>
          </div>
          <p className="quiet verify-note">Illustration. These are prepared examples, not live results. Verify Claim is a research preview and its calibration is pending.</p>
        </div>
      </div>
    </section>
  );
}
