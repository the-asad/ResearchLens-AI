import type { ReactNode } from "react";
import { SceneController } from "@/components/landing/motion";
import { HeadsQuote, Lines, Sheet } from "@/components/landing/parts";

/* What sign-in and sign-up both show below the form. Illustrations quote Vaswani et al. (2017). */

/** A project folder with its papers standing in it. */
export const FolderDrawing = ({ empty }: { empty?: boolean }) => (
  <div className="af" aria-hidden>
    {!empty && <><Sheet className="af-2"><b>Your second paper</b><Lines w={[100, 82]} /></Sheet><Sheet className="af-1"><b>Attention Is All You Need</b><Lines w={[100, 88, 94]} /></Sheet></>}
    <p>Transformer reading</p>
  </div>
);

/** Page 5, with the sentence every example here comes back to. */
export const PageFive = ({ className = "" }: { className?: string }) => (
  <Sheet className={`a-page ${className}`} page="5">
    <p className="paper-h">3.2.2&ensp;Multi-Head Attention</p>
    <Lines w={[100, 95]} />
    <p className="paper-p"><mark><HeadsQuote /></mark></p>
    <Lines w={[97, 100, 62]} />
    <span className="page-tab">p. 5</span>
  </Sheet>
);

const NEST = ["You", "Workspace", "Project", "Papers"];

/** The same words about privacy on both pages, beside the same nested boundaries as the homepage. */
export function PrivateSection() {
  const nest = NEST.reduceRight<ReactNode>(
    (inner, name, i) => <div className="ring" style={{ "--i": i } as React.CSSProperties}><span className="ring-name">{name}</span>{inner}</div>,
    <div className="ring glass" data-on="true" style={{ "--i": 4 } as React.CSSProperties}><span className="ring-name">Evidence search</span><div className="ring-core"><p><mark>8 parallel attention layers</mark><span>Page 5</span></p><p><mark>Table 3, base row</mark><span>Page 9</span></p></div></div>,
  );
  return (
    <section className="a-scene" data-scene aria-labelledby="private-title">
      <div className="wrap a-split">
        <div>
          <h2 id="private-title">Private by design.</h2>
          <ul className="a-private">
            <li><h3>Private storage</h3><p>Your files are kept under your account and opened through short-lived links.</p></li>
            <li><h3>Your project only</h3><p>A question searches the project you choose, and nothing outside it.</p></li>
            <li><h3>Row-level security</h3><p>The database itself returns only the records you own.</p></li>
          </ul>
          <p className="quiet">Text needed for indexing, answers and verification is sent to the AI services ResearchLens uses. It is not processed only on your device.</p>
        </div>
        <div className="rings" aria-hidden>{nest}</div>
      </div>
    </section>
  );
}

/** Last on each page. The button returns to the form at the top; the page's scenes also start here. */
export function BackToForm({ title, text, label, field }: { title: string; text: string; label: string; field: string }) {
  return (
    <>
      <SceneController />
      <section className="a-end" aria-labelledby="end-title">
        <div className="wrap"><div className="a-end-card glass"><h2 id="end-title">{title}</h2><p>{text}</p><a href={`#${field}`} className="btn primary">{label}</a></div></div>
      </section>
    </>
  );
}
