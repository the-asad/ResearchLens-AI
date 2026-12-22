"use client";

import { Fragment, useState } from "react";
import { ChevronDown, CircleHelp } from "lucide-react";
import { BASE_ROW, CLAIMS, EIGHT_GPUS, HARDWARE, HEADS, MATRIX, NEAR, PAPER, STATES } from "./content";
import { backTo, Finale, Lesson, MiniMatrix, PageSheet, PositionMark, Slip, Stop, TableThree, Timeline, VerdictPanel, VERDICTS } from "./parts";
import { Stories } from "./story";

/** Verify Claim, explained by checking a few claims by hand. No part of this calls the product's engine. */
export function VerifyLessons({ examples, onPick }: { examples: string[]; onPick: (claim: string) => void }) {
  const pick = (c: string) => {
    onPick(c);
    backTo("claim");
  };
  return (
    <>
      <SupportedStory />
      <ContradictedStory />
      <SilentStory />
      <Compound />
      <OnePosition />
      <MatrixDemo />
      <States />
      <Lesson id="why-verdict" title="Why this verdict?" lead="Nine things happen, always in this order. A language model reads the passages. It does not choose the verdict." note={null} className="lesson-split">
        <Timeline steps={[
          { name: "Claim analyzed", text: "An opinion or a recommendation is turned back here, before any search.", show: <p className="ls-say">“{CLAIMS.compound}”</p> },
          { name: "Claim parts identified", text: "A sentence that says two things becomes two parts. If splitting would change its meaning, it is checked whole.", show: <ol className="ls-two"><li>8 attention heads</li><li>32 GPUs</li></ol> },
          { name: "Evidence retrieved", text: "Each part gets its own search of the papers you chose.", show: <ul className="ls-strips" aria-hidden>{[88, 100, 74, 92].map((w) => <li key={w} style={{ width: `${w}%` }} />)}</ul> },
          { name: "Provenance validated", text: "A passage that cannot be traced to its paper and page is thrown out.", show: <p className="ls-cited"><span className="eid">E1</span><i aria-hidden /><b>Page 5</b></p> },
          { name: "Evidence stance determined", text: "Each passage is read against the part: it supports, contradicts, qualifies, or does not decide.", show: <p className="ls-marks"><PositionMark value="SUPPORTS" /><PositionMark value="CONTRADICTS" /></p> },
          { name: "Passages aggregated by paper", text: "However many passages a paper has, it takes one position.", show: <div className="ls-pile" aria-hidden><i /><i /><i /></div> },
          { name: "Evidence matrix formed", text: "One row for each paper and claim part, with its evidence. You can open every one.", show: <div className="ls-cells" aria-hidden>{Array.from({ length: 6 }, (_, i) => <i key={i} data-c={i % 3} />)}</div> },
          { name: "Deterministic verdict produced", text: "Fixed rules turn the matrix into a verdict. The same matrix always gives the same one.", show: <p className="ls-seal" data-tone="danger"><VerdictIcon />{VERDICTS.CONTRADICTED.label}</p> },
          { name: "Citations attached", text: "Every line of the explanation carries the passages it rests on.", show: <p className="ls-cited"><span className="eid" data-on="true">E2</span><i aria-hidden /><b>Page 7</b></p> },
        ]} />
      </Lesson>
      <Finale title="Put a claim beside its evidence." text="Choose a claim, or write your own. Nothing is sent until you press Verify claim." chips={examples.slice(0, 3)} onPick={pick} action="Verify a claim" fieldId="claim" />
      <Stories />
    </>
  );
}

const VerdictIcon = () => {
  const Icon = VERDICTS.CONTRADICTED.icon;
  return <Icon aria-hidden />;
};

function SupportedStory() {
  return (
    <Lesson id="supported" title="When the paper says the same" lead="Follow one claim to its verdict. The verdict is the last thing to arrive.">
      <div className="hold" data-story data-hold>
        <div className="held verify-held">
          <span className="ls-rail" aria-hidden><i data-line /></span>
          <ol>
          <li data-at={0}>
            <div className="held-cap"><h3>Claim</h3><p>One factual statement.</p></div>
            <div className="held-piece p-question glass-warm"><p>“{CLAIMS.supported}”</p></div>
          </li>
          <li data-at={1}>
            <div className="held-cap"><h3>Evidence found</h3><p>The sentence is marked where it stands, on page 5.</p></div>
            <div className="held-piece p-left"><PageSheet q={HEADS} /></div>
          </li>
          <li data-at={2}>
            <div className="held-cap"><h3>A second passage agrees</h3><p>Table 3 gives the same number for the base model.</p></div>
            <div className="held-piece p-second"><Slip q={BASE_ROW} id="E2" /></div>
          </li>
          <li data-at={3}>
            <div className="held-cap"><h3>The paper takes a position</h3><p>Two passages, one paper, one position.</p></div>
            <div className="held-piece p-position"><span>{PAPER}</span><PositionMark value="SUPPORTS" large /></div>
          </li>
          <li data-at={4}>
            <div className="held-cap"><h3>The matrix gets its row</h3><p>With the pages it rests on.</p></div>
            <div className="held-piece p-matrix"><MiniMatrix label="Illustrative evidence matrix, one row" rows={[{ paper: PAPER, position: "SUPPORTS", refs: [HEADS, BASE_ROW] }]} /></div>
          </li>
          <li data-at={5}>
            <div className="held-cap"><h3>Only now, a verdict</h3><p>It follows from the row above it.</p></div>
            <div className="held-piece p-verdict"><VerdictPanel verdict="SUPPORTED">The paper states the same number of heads.</VerdictPanel></div>
          </li>
          </ol>
        </div>
      </div>
    </Lesson>
  );
}

function ContradictedStory() {
  return (
    <Lesson id="contradicted" title="When the paper says otherwise" lead="This claim is wrong on purpose. Put it beside the paper and you can see why.">
      <div className="ls-versus" data-story>
        <div className="ls-side" data-at={0}><h3>The claim says</h3><p className="ls-big">16</p><p className="ls-side-q">“{CLAIMS.contradicted}”</p></div>
        <p className="ls-unequal" data-at={1}><span aria-hidden>≠</span><span className="sr-only">does not equal</span></p>
        <div className="ls-side ls-side-paper paper" data-at={1}><h3>The paper says</h3><p className="ls-big">8</p><p className="ls-side-q"><mark className="hl">{HEADS.quote}</mark></p><p className="ls-side-at">Page 5, section 3.2.2</p></div>
        <div className="ls-versus-table paper" data-at={2}><TableThree /><p>The same table lists 16 heads for a variation, and the paper’s larger model uses 16 too. The claim is about the <b>base</b> model, so only the first row decides it.</p></div>
        <div className="ls-versus-end">
          <MiniMatrix data-at={3} label="Illustrative evidence matrix, one row" rows={[{ paper: PAPER, position: "CONTRADICTS", refs: [HEADS, BASE_ROW] }]} />
          <div data-at={4}><VerdictPanel verdict="CONTRADICTED">Claim: 16. Evidence: 8.</VerdictPanel></div>
        </div>
      </div>
    </Lesson>
  );
}

function SilentStory() {
  return (
    <Lesson id="silent" title="When the paper does not say" lead="Finding passages is not the same as finding evidence." className="lesson-stop">
      <Stop
        steps={[
          { name: "Claim", text: `“${CLAIMS.silent}”` },
          { name: "Paper searched", text: "Every page of the paper you chose." },
          { name: "Closest passages read", text: "They touch the subject. None of them reports a speech test." },
          { name: "Evidence too weak to decide", text: "The paper supports nothing here, and it contradicts nothing." },
        ]}
        near={NEAR}
        end={<div className="ls-insufficient"><CircleHelp strokeWidth={1.5} aria-hidden /><div><h3>Insufficient evidence</h3><p>The claim may be true. This paper cannot show it.</p></div></div>}
        blank="Not supported, not contradicted"
        closing="ResearchLens does not convert missing evidence into confidence."
      />
    </Lesson>
  );
}

function Compound() {
  return (
    <Lesson id="compound" title="One sentence can contain several claims." lead="Each part is checked by itself, so a true half cannot carry a false one.">
      <div className="ls-compound" data-story>
        <p className="ls-whole" data-at={0}>“The base Transformer <span data-part="1">uses 8 attention heads</span> and <span data-part="2">was trained on 32 GPUs</span>.”</p>
        <span className="ls-splitmark" data-at={1} aria-hidden />
        <div className="ls-branch" data-at={1}><h3>Claim part 1</h3><p className="ls-branch-c">The base Transformer uses 8 attention heads</p><Slip q={HEADS} id="E1" /><PositionMark value="SUPPORTS" large /></div>
        <div className="ls-branch" data-at={1}><h3>Claim part 2</h3><p className="ls-branch-c">The base Transformer was trained on 32 GPUs</p><Slip q={HARDWARE} id="E2" /><PositionMark value="CONTRADICTS" large /></div>
        <div className="ls-join" data-at={2}><VerdictPanel verdict="CONTRADICTED">One part is false, so the sentence is not true as written.</VerdictPanel></div>
        <div className="ls-rules" data-at={3}>
          <h3>How the parts are put together</h3>
          <dl>
            <div><dt>Any part contradicted</dt><dd>Contradicted</dd></div>
            <div><dt>Otherwise, papers disagree on any part</dt><dd>Mixed evidence</dd></div>
            <div><dt>Every part supported</dt><dd>Supported</dd></div>
            <div><dt>No part established</dt><dd>Insufficient evidence</dd></div>
            <div><dt>Anything else</dt><dd>Partially supported</dd></div>
          </dl>
        </div>
      </div>
    </Lesson>
  );
}

function OnePosition() {
  return (
    <Lesson id="one-position" title="One paper. One position." lead="This paper mentions its 8 GPUs four times. That is still one paper saying it, not four.">
      <div className="ls-gather" data-story>
        <p className="ls-gather-claim" data-at={0}>“The Transformer was trained on 8 GPUs.”</p>
        <ul className="ls-four" data-at={0}>{EIGHT_GPUS.map((q) => <li key={q.id}><Slip q={q} id={q.id} /></li>)}</ul>
        <svg className="ls-funnel" data-at={1} viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden>{[12.5, 37.5, 62.5, 87.5].map((x) => <path key={x} d={`M${x} 0V8C${x} 26 50 14 50 40`} />)}</svg>
        <p className="ls-one" data-at={1}><b>{PAPER}</b><PositionMark value="SUPPORTS" large /></p>
        <div className="ls-three" data-at={2}>
          <h3>Then papers are compared with papers</h3>
          <p>With three papers, say A, B and C, there are three positions to weigh, however long each paper is.</p>
          <ul>{([["A", "SUPPORTS"], ["B", "CONTRADICTS"], ["C", "SUPPORTS"]] as const).map(([n, p]) => <li key={n} className="paper"><b>Paper {n}</b><PositionMark value={p} /></li>)}</ul>
        </div>
        <div data-at={3}><VerdictPanel verdict="MIXED_EVIDENCE">Two against one is not a win. Papers that disagree are reported as disagreeing.</VerdictPanel></div>
      </div>
    </Lesson>
  );
}

function MatrixDemo() {
  const [open, setOpen] = useState<number | null>(0);
  return (
    <Lesson id="matrix-demo" title="The evidence matrix" lead="One sentence with four parts, checked against one paper. Open a row to read the passage behind it.">
      <table role="table" className="matrix ls-matrix ls-matrix-full" data-story>
        <caption className="sr-only">Illustrative evidence matrix with four claim parts</caption>
        <thead role="rowgroup"><tr role="row">{["Paper", "Claim part", "Position", "Evidence", "Page"].map((h) => <th key={h} role="columnheader" scope="col">{h}</th>)}<th role="columnheader" scope="col"><span className="sr-only">Details</span></th></tr></thead>
        <tbody role="rowgroup">
          {MATRIX.map((r, i) => (
            <Fragment key={r.part}>
              <tr role="row" data-at={i} data-open={open === i}>
                <th role="rowheader" scope="row">{r.paper}</th>
                <td role="cell" data-label="Claim part">{r.part}</td>
                <td role="cell" data-label="Position"><PositionMark value={r.position} /></td>
                <td role="cell" data-label="Evidence">{r.refs.length ? <span className="matrix-refs">{r.refs.map((x) => <span key={x.id} className="eid">{x.id}</span>)}</span> : <span className="text-muted">None that decides it</span>}</td>
                <td role="cell" data-label={r.refs.length ? "Page" : undefined} className="matrix-pages">{r.refs.map((x) => x.page).join(", ")}</td>
                <td role="cell" className="matrix-more"><button type="button" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}><span>{open === i ? "Close" : "Read"}<span className="sr-only"> the evidence for part {i + 1}</span></span><ChevronDown className="size-4" aria-hidden /></button></td>
              </tr>
              {open === i && (
                <tr role="row" className="matrix-detail"><td role="cell" colSpan={6}>
                  {r.refs.length ? <div className="ls-row-open">{r.refs.map((x) => <Slip key={x.id} q={x} id={x.id} />)}</div> : <p className="ls-row-none">Passages were found, but none says whether speech was tested. The row stays empty instead of guessing.</p>}
                </td></tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
    </Lesson>
  );
}

function States() {
  const [i, setI] = useState(0);
  const s = STATES[i];
  return (
    <Lesson id="states" title="Claims do not all end the same way." lead="These are the seven ways a check can end. Choose one to see what leads to it." note="Illustrative verdict states">
      <div className="ls-states">
        <ul aria-label="Verdict states">
          {STATES.map((x, n) => {
            const v = VERDICTS[x.verdict];
            return <li key={x.verdict}><button type="button" aria-pressed={n === i} data-tone={v.tone} onClick={() => setI(n)}><v.icon aria-hidden />{v.label}</button></li>;
          })}
        </ul>
        <div className="ls-state" role="status">
          <div key={s.verdict} className="ls-turn">
            <p className="ls-state-claim">“{s.claim}”{s.made && <small>Made-up claim and papers</small>}</p>
            {s.rows.length ? <MiniMatrix rows={s.rows} label={`Illustrative matrix for ${VERDICTS[s.verdict].label}`} /> : <p className="ls-row-none">{s.none}</p>}
            <VerdictPanel verdict={s.verdict}>{s.headline}</VerdictPanel>
            <dl><div><dt>What it means</dt><dd>{s.means}</dd></div><div><dt>What leads to it</dt><dd>{s.cause}</dd></div></dl>
          </div>
        </div>
      </div>
    </Lesson>
  );
}
