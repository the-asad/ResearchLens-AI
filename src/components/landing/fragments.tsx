import type { ReactNode } from "react";
import { HeadsQuote, Lines } from "./parts";

export type Fragment = {
  id: "pdf" | "text" | "table" | "note" | "cap" | "scan" | "ref" | "claim";
  /** What it is, and what makes it hard for a reader. */
  name: string;
  why: string;
  paper?: boolean;
  /** When it joins the desk as the reader scrolls: 0 is there from the start. Matches HARD in problem.tsx. */
  wave: number;
  /** The page it is printed on. */
  page?: number;
  /** Fragments that become evidence say what ResearchLens recognises in them. The others stay in the folder. */
  tag?: [string, string];
  body: ReactNode;
};

/**
 * The things on a researcher's desk. The problem section and the seven steps show the same objects, so
 * nothing appears from nowhere. Sentences, numbers and the citation are quoted from Vaswani et al. (2017);
 * the claim is an illustration.
 */
export const FRAGMENTS: Fragment[] = [
  { id: "pdf", wave: 0, name: "A scientific PDF", why: "15 pages, one useful sentence", paper: true, body: <><p className="pdf-title">Attention Is All You Need</p><Lines w={[70, 52]} /><Lines w={[100, 96, 100, 92, 98, 64]} /><p className="pdf-count">15 pages</p></> },
  { id: "scan", wave: 0, name: "A scanned page", why: "You cannot search it", paper: true, tag: ["Scanned page", "Read with OCR"], body: <Lines w={[90, 100, 84, 96, 70, 92, 100, 60]} /> },
  { id: "text", wave: 0, page: 5, name: "A marked paragraph", why: "Highlighted, then lost", paper: true, tag: ["Paragraph", "Text is extracted"], body: <><Lines w={[100, 92]} /><p><mark><HeadsQuote /></mark></p><Lines w={[96, 60]} /></> },
  { id: "table", wave: 1, page: 9, name: "A table", why: "The number is in one cell", paper: true, tag: ["Table", "Rows and columns are kept"], body: <><p className="paper-cap">Table 3</p><p className="mini-row"><span><i>N</i> 6</span><span><mark><i>h</i> 8</mark></span><span><i>d<sub>k</sub></i> 64</span></p></> },
  { id: "cap", wave: 2, page: 4, name: "A figure caption", why: "Easy to forget where it was", paper: true, tag: ["Figure caption", "Caption text is indexed"], body: <p>Figure 2: Multi-Head Attention</p> },
  { id: "note", wave: 3, name: "A handwritten note", why: "Only you know what it means", tag: ["Handwriting", "Recognised, sometimes imperfectly"], body: <p className="hand">compare with Table&nbsp;3</p> },
  { id: "ref", wave: 3, name: "A citation", why: "It points somewhere else", paper: true, body: <p>…such as word-piece <b>[38]</b> and byte-pair <b>[31]</b> representations.</p> },
  { id: "claim", wave: 4, name: "A conflicting statement", why: "Page 5 says 8", body: <p>“It uses 16 heads.”</p> },
];

/** One piece of the desk, with its page number on a tab where it has one. */
export const Frag = ({ f, children }: { f: Fragment; children?: ReactNode }) => (
  <div className={`frag f-${f.id}${f.paper ? " sheet" : ""}`} data-w={f.wave}>
    {f.body}
    {f.page && <span className="page-tab">p. {f.page}</span>}
    {children}
  </div>
);
