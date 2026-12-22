/** One stored passage, as shown in an example: its words, and where they are. */
export type Passage = { documentId: string; title: string; page: number; to: number; section: string | null; type: string; quote: string };
export type QuestionExample = { question: string; passage: Passage };
/** "5", or "4–5" when the stored passage runs over a page break. */
export const pageText = (p: Passage) => (p.to > p.page ? `${p.page}–${p.to}` : `${p.page}`);
export const pageWord = (p: Passage) => `${p.to > p.page ? "Pages" : "Page"} ${pageText(p)}`;
/** `says` is what the quoted passage itself states about the claim. It is not a verdict from the product. */
export type ClaimExample = { claim: string; says: "agrees" | "differs" | "silent"; passage: Passage | null };
export type Demo = { own: boolean; e1: Passage; e2: Passage; others: Passage[] };
export type Guide = { questions: QuestionExample[]; claims: ClaimExample[]; absent: string | null; demo: Demo | null };
/** Evidence types on each page, in page order. */
export type MapData = string[][];

/** Openers that fit any paper, for libraries we hold no checked examples for. */
export const OPENERS = ["Which datasets were used?", "What limitations do the authors report?", "What was the main result, and on which page?"];

/** For readers whose own papers have no prepared example. Quoted from the paper and shown as an illustration. */
const V = { documentId: "", title: "Attention Is All You Need" };
export const ILLUSTRATION: Demo = {
  own: false,
  e1: { ...V, page: 5, to: 5, section: "3.2.2 Multi-Head Attention", type: "text", quote: "In this work we employ h = 8 parallel attention layers, or heads." },
  e2: { ...V, page: 9, to: 9, section: "Table 3", type: "table", quote: "N = 6 | dmodel = 512 | dff = 2048 | h = 8" },
  others: [
    { ...V, page: 7, to: 7, section: "5.3 Optimizer", type: "text", quote: "We used the Adam optimizer [20] with β₁ = 0.9, β₂ = 0.98" },
    { ...V, page: 7, to: 7, section: "5.2 Hardware and Schedule", type: "text", quote: "We trained our models on one machine with 8 NVIDIA P100 GPUs." },
    { ...V, page: 3, to: 3, section: "3.1 Encoder and Decoder Stacks", type: "text", quote: "The encoder is composed of a stack of N = 6 identical layers." },
  ],
};
