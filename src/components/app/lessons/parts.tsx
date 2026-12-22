import type { ReactNode } from "react";
import { ArrowUp, CircleCheck, CircleHelp, CircleMinus, CircleX, CloudOff, MessageCircleQuestion, Scale, TriangleAlert, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EvidenceGlyph } from "@/components/app/evidence-type";
import { PAPER, TABLE3, type Ending, type Quote, type Row } from "./content";

/* What the two teaching pages are made of. Pages and passages are paper; only what is chosen is glass. */

type Tone = "success" | "danger" | "warning" | "neutral";
export const VERDICTS: Record<Ending, { label: string; tone: Tone; icon: LucideIcon }> = {
  SUPPORTED: { label: "Supported", tone: "success", icon: CircleCheck },
  CONTRADICTED: { label: "Contradicted", tone: "danger", icon: CircleX },
  PARTIALLY_SUPPORTED: { label: "Partially supported", tone: "warning", icon: TriangleAlert },
  MIXED_EVIDENCE: { label: "Mixed evidence", tone: "warning", icon: Scale },
  INSUFFICIENT_EVIDENCE: { label: "Insufficient evidence", tone: "warning", icon: CircleHelp },
  NOT_VERIFIABLE: { label: "Not verifiable", tone: "neutral", icon: MessageCircleQuestion },
  UNAVAILABLE: { label: "Unavailable", tone: "neutral", icon: CloudOff },
};
const POSITIONS: Record<Row["position"], { label: string; tone: Tone; icon: LucideIcon }> = {
  SUPPORTS: { label: "Supports", tone: "success", icon: CircleCheck },
  CONTRADICTS: { label: "Contradicts", tone: "danger", icon: CircleX },
  NO_POSITION: { label: "No position", tone: "neutral", icon: CircleMinus },
};

export function PositionMark({ value, large }: { value: Row["position"]; large?: boolean }) {
  const p = POSITIONS[value];
  return <span className="ls-pos" data-tone={p.tone} data-large={large}><p.icon aria-hidden />{p.label}</span>;
}

/** The product's verdict panel, in the same shape as a real one. */
export function VerdictPanel({ verdict, children }: { verdict: Ending; children: ReactNode }) {
  const v = VERDICTS[verdict];
  return (
    <div className="ruling ls-ruling" data-tone={v.tone}>
      <div className="ruling-head">
        <span className="ruling-seal" aria-hidden><v.icon strokeWidth={1.5} /></span>
        <div><p className="ls-verdict">{v.label}</p><p>{children}</p></div>
      </div>
    </div>
  );
}

/** One teaching section: a title, a plain sentence, and what it shows. */
export function Lesson({ id, title, lead, note, children, className = "" }: { id: string; title: string; lead: ReactNode; note?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`lesson ${className}`} aria-labelledby={id}>
      <Drift />
      <header className="lesson-head">
        <h2 id={id}>{title}</h2>
        <p>{lead}</p>
        {note !== null && <p className="lesson-note">{note ?? <>Illustration, using <cite>{PAPER}</cite></>}</p>}
      </header>
      {children}
    </section>
  );
}

/** Behind each section: a page outline, a soft disc and a citation thread that shift a little as it passes. */
function Drift() {
  return (
    <div className="drift" aria-hidden>
      <i className="drift-disc" /><i className="drift-page" />
      <svg viewBox="0 0 260 180" fill="none"><path d="M8 24h70c14 0 14 48 28 48h64c14 0 14 72 28 72h48" /><circle cx="8" cy="24" r="4" /><circle cx="128" cy="72" r="3.5" /><circle cx="250" cy="144" r="5" /></svg>
    </div>
  );
}

const Lines = ({ w }: { w: number[] }) => <span className="ls-lines" aria-hidden>{w.map((x, i) => <i key={i} style={{ width: `${x}%` }} />)}</span>;

/** Table 3, a few rows of it. The base row is the evidence, and its h cell is the fact. */
export function TableThree() {
  return (
    <table className="ls-table">
      <caption>Table 3, first rows</caption>
      <thead><tr>{TABLE3.columns.map((c, i) => <th key={i} scope="col">{c === "dmodel" ? <>d<sub>model</sub></> : c === "dk" ? <>d<sub>k</sub></> : c || <span className="sr-only">Row</span>}</th>)}</tr></thead>
      <tbody>{TABLE3.rows.map((r, i) => <tr key={i} data-base={i === 0}>{r.map((c, j) => (j === 0 ? <th key={j} scope="row">{c}</th> : <td key={j}>{i === 0 && j === 3 ? <mark className="hl">{c}</mark> : c}</td>))}</tr>)}</tbody>
    </table>
  );
}

/** A page of the paper, with the passage marked where it stands. */
export function PageSheet({ q, className = "" }: { q: Quote; className?: string }) {
  return (
    <div className={`paper ls-sheet ${className}`}>
      <p className="ls-sheet-title">{PAPER}</p>
      <Lines w={[100, 94, 97]} />
      {q.type === "table" && q.page === 9 ? <TableThree /> : <><p className="ls-sheet-h">{q.heading}</p><p className="ls-sheet-q"><mark className="hl">{q.quote}</mark></p></>}
      <Lines w={[98, 100, 91, 58]} />
      <p className="ls-sheet-n">Page {q.page}</p>
    </div>
  );
}

/** A passage cut from its page. */
export function Slip({ q, id, children, className = "" }: { q: Quote; id?: string; children?: ReactNode; className?: string }) {
  return (
    <div className={`paper ls-slip ${className}`} data-type={q.type}>
      <p className="ls-slip-top">{id && <span className="eid">{id}</span>}<span>{q.heading}</span><b>Page {q.page}</b></p>
      <p className="ls-slip-q">{q.type === "table" && q.page === 9 ? <><i>N</i> = 6, <mark className="hl"><i>h</i> = 8</mark>, BLEU 25.8</> : id ? <mark className="hl">{q.quote}</mark> : q.quote}</p>
      <p className="ls-slip-type"><EvidenceGlyph type={q.type} />{q.type === "table" ? "Table" : q.type === "figure" ? "Figure caption" : "Text"}</p>
      {children}
    </div>
  );
}

/** The evidence matrix, read only. Phones read each row as a card. */
export function MiniMatrix({ rows, label, "data-at": at }: { rows: Row[]; label: string; "data-at"?: number }) {
  const parts = rows.some((r) => r.part);
  return (
    <div className="lsm" data-at={at}>
    <table role="table">
      <caption className="sr-only">{label}</caption>
      <thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">Paper</th>{parts && <th role="columnheader" scope="col">Claim part</th>}<th role="columnheader" scope="col">Position</th><th role="columnheader" scope="col">Evidence</th></tr></thead>
      <tbody role="rowgroup">
        {rows.map((r, i) => (
          <tr role="row" key={i}>
            <th role="rowheader" scope="row">{r.paper}</th>
            {parts && <td role="cell" data-label="Claim part">{r.part}</td>}
            <td role="cell" data-label="Position"><PositionMark value={r.position} /></td>
            <td role="cell" data-label="Evidence">{r.refs.length ? <span>{r.refs.map((x) => `${x.id}, page ${x.page}`).join("; ")}</span> : <span className="text-muted">{r.position === "NO_POSITION" ? "None that decides it" : "Its own passages"}</span>}</td>
          </tr>
        ))}
      </tbody>
    </table>
    </div>
  );
}

export type Step = { name: string; text: string; show?: ReactNode };

/** What really happens, in order. The line is drawn by scrolling. */
export function Timeline({ steps }: { steps: Step[] }) {
  return (
    <div className="ls-time" data-story>
      <span className="ls-rail" aria-hidden><i data-line /></span>
      <ol>
        {steps.map((s, i) => (
          <li key={s.name} data-at={i}>
            <span className="ls-num" aria-hidden>{String(i + 1).padStart(2, "0")}</span>
            <div className="ls-time-text"><h3>{s.name}</h3><p>{s.text}</p></div>
            {s.show && <div className="ls-time-show">{s.show}</div>}
          </li>
        ))}
      </ol>
    </div>
  );
}

/** The search that ends without an answer: the line is drawn, then it stops short of the result. */
export function Stop({ steps, near, end, blank, closing }: { steps: [Step, Step, Step, Step]; near: { quote: Quote; not: string }[]; end: ReactNode; blank: string; closing: string }) {
  return (
    <div className="ls-stop" data-story>
      <div className="ls-stop-trail">
        <span className="ls-rail" aria-hidden><i data-line /></span>
        <ol>
          {steps.map((s, i) => (
            <li key={s.name} data-at={i}>
              <h3>{s.name}</h3>
              <p>{s.text}</p>
              {i === 2 && <ul className="ls-near">{near.map((n) => <li key={n.quote.id}><Slip q={n.quote}><p className="ls-not"><CircleMinus aria-hidden />{n.not}</p></Slip></li>)}</ul>}
            </li>
          ))}
        </ol>
      </div>
      <div className="ls-gap" data-at={4} aria-hidden><i /></div>
      <div className="ls-end" data-at={5}>
        {end}
        <p className="ls-blank">{blank}</p>
      </div>
      <p className="ls-closing" data-at={6}>{closing}</p>
    </div>
  );
}

/** Back to the field: scrolls there, then puts the cursor in it. Nothing is sent. */
export function backTo(fieldId: string) {
  const el = document.getElementById(fieldId);
  if (!el) return;
  el.focus({ preventScroll: true });
  el.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}

export function Finale({ title, text, chips, onPick, action, fieldId }: { title: string; text: string; chips: string[]; onPick: (t: string) => void; action: string; fieldId: string }) {
  return (
    <section className="ls-finale" aria-labelledby={`${fieldId}-end`}>
      <h2 id={`${fieldId}-end`}>{title}</h2>
      <p>{text}</p>
      <ul className="chips">{chips.map((c) => <li key={c}><button type="button" className="chip" onClick={() => onPick(c)}>{c}</button></li>)}</ul>
      <Button type="button" size="lg" onClick={() => backTo(fieldId)}><ArrowUp className="size-4" aria-hidden />{action}</Button>
    </section>
  );
}
