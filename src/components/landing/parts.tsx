import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/* Shared pieces of the public pages. Quoted sentences come from Vaswani et al. (2017). */

export type Tone = "ok" | "no" | "wa";

/** Grey bars stand in for text we do not quote. Never invented prose. */
export const Lines = ({ w }: { w: number[] }) => (
  <span className="lines" aria-hidden>
    {w.map((n, i) => <span key={i} style={{ width: `${n}%` }} />)}
  </span>
);

export const Sheet = ({ children, className, page, head = "Attention Is All You Need" }: { children: ReactNode; className?: string; page?: ReactNode; head?: string }) => (
  <div className={cn("sheet", className)}>
    {page !== undefined && (
      <p className="sheet-head">
        <span data-part="paper">{head}</span>
        <span data-part="page">{page}</span>
      </p>
    )}
    {children}
  </div>
);

export const HeadsQuote = () => <>In this work we employ <i>h</i> = 8 parallel attention layers, or heads.</>;

/** Columns quoted from the base row of Table 3, page 9. */
export function BaseRow({ cell }: { cell?: ReactNode }) {
  return (
    <table className="paper-table">
      <thead>
        <tr><th scope="col"><span className="sr-only">Model</span></th><th scope="col"><i>N</i></th><th scope="col"><i>d</i><sub>model</sub></th><th scope="col"><i>h</i></th><th scope="col"><i>d<sub>k</sub></i></th></tr>
      </thead>
      <tbody>
        <tr><th scope="row">base</th><td>6</td><td>512</td><td>{cell ?? <mark>8</mark>}</td><td>64</td></tr>
      </tbody>
    </table>
  );
}

export function VerdictIcon({ tone }: { tone: Tone }) {
  return (
    <svg viewBox="0 0 20 20" className="v-icon" aria-hidden>
      <circle cx="10" cy="10" r="8" />
      <path d={tone === "ok" ? "m6.5 10.3 2.4 2.4 4.6-5" : tone === "no" ? "m7 7 6 6m0-6-6 6" : "M6.5 10h7"} />
    </svg>
  );
}

export const Verdict = ({ tone, children, className }: { tone: Tone; children: ReactNode; className?: string }) => (
  <span className={cn("verdict", tone, className)}><VerdictIcon tone={tone} />{children}</span>
);
