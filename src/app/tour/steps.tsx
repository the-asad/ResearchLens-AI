import type { ReactNode } from "react";
import { CARDS } from "@/components/landing/evidence";
import { Card, Folder, PageFive } from "@/components/landing/flow";
import { Frag, FRAGMENTS } from "@/components/landing/fragments";
import { Lines, Sheet, Verdict } from "@/components/landing/parts";

/*
 * One example, followed from upload to verdict. Sentences, numbers and pages are quoted from Vaswani et al.
 * (2017); the questions and claims are illustrations. Each step describes something the product really does.
 */
export type TourStep = { id: string; group: string; name: string; title: string; text: string; note?: string; picture: ReactNode };

const E1 = CARDS.find((c) => c.hit === "E1")!;
const E2 = CARDS.find((c) => c.hit === "E2")!;
const Chip = ({ children }: { children: string }) => <span className="chip">{children}</span>;
const Question = () => <p className="story-q">How many attention heads does the base model use?</p>;
const Answer = ({ both }: { both?: boolean }) => <p className="story-a">The base model uses 8 parallel attention heads. <Chip>E1</Chip>{both && <> <Chip>E2</Chip></>}</p>;
const Claim = () => <p className="story-q">“The base model uses 8 attention heads.”</p>;

export const STEPS: TourStep[] = [
  {
    id: "upload", group: "Prepare", name: "Upload", title: "Put your papers in a folder",
    text: "Create a project for one research question, then add PDFs, or photos of your notes. The folder is private to your account.",
    note: "PDFs up to 50 MB, images up to 15 MB.",
    picture: <Folder><Sheet><p className="pdf-title">Attention Is All You Need</p><Lines w={[90, 100, 80]} /></Sheet><p className="hand">compare with Table 3</p></Folder>,
  },
  {
    id: "understand", group: "Prepare", name: "Understand", title: "Each kind of content is recognised",
    text: "Paragraphs, tables, captions, scanned pages and handwriting are read for what they are. A table keeps its rows and columns.",
    note: "Figure images are not interpreted, only their captions. Handwriting can be misread.",
    picture: <div className="kinds">{FRAGMENTS.filter((f) => f.tag).map((f) => <div key={f.id}><Frag f={f} /><p className="tag"><b>{f.tag![0]}</b><span>{f.tag![1]}</span></p></div>)}</div>,
  },
  {
    id: "structure", group: "Prepare", name: "Structure", title: "Every passage keeps its address",
    text: "The paper becomes evidence cards. Each card carries the paper, page, section and type of source it came from, so it can always be traced back.",
    picture: (
      <div className="address">
        <Card c={{ ...E1, hit: undefined }} />
        <dl>{[["Paper", "Attention Is All You Need"], ["Page", "5"], ["Section", "3.2.2 Multi-Head Attention"], ["Source type", "Text"]].map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      </div>
    ),
  },
  {
    id: "index", group: "Prepare", name: "Index", title: "The cards become searchable by meaning",
    text: "Each card is indexed, so a question can find a passage even when it uses different words. Your document list shows how far each paper has got.",
    picture: <ul className="drawer">{CARDS.filter((c) => c.text).slice(0, 7).map((c) => <li key={c.id}><span>Page {c.page}</span><b>{c.text}</b></li>)}</ul>,
  },
  {
    id: "ask", group: "Ask", name: "Ask", title: "Ask in your own words",
    text: "Choose a project, or a few papers inside it, and ask. Only the papers you choose are searched.",
    picture: <div className="asking"><p className="scope">Transformer reading, 1 paper</p><div className="field"><Question /></div></div>,
  },
  {
    id: "retrieve", group: "Ask", name: "Retrieve", title: "The passages that fit come forward",
    text: "Cards are compared with your question. The ones that can answer it are kept, and the rest step back.",
    picture: <div className="cards sift">{CARDS.slice(0, 9).map((c) => <Card key={c.id} c={c} />)}</div>,
  },
  {
    id: "answer", group: "Ask", name: "Answer", title: "The answer is written from that evidence",
    text: "Only the selected passages are used. Each statement carries the number of the evidence it rests on.",
    picture: <div className="reasoned"><div className="cards few"><Card c={E1} /><Card c={E2} /></div><Answer both /></div>,
  },
  {
    id: "cite", group: "Ask", name: "Cite", title: "Every citation opens its page",
    text: "Select E1 and you see the passage. Open it, and the paper opens at page 5, where the sentence stands.",
    picture: <div className="cited"><Answer /><span className="down" /><PageFive /></div>,
  },
  {
    id: "verify", group: "Verify", name: "Verify", title: "Now hold a claim against the evidence",
    text: "Write a statement you want to check. ResearchLens looks for passages that bear on it before it says anything about it.",
    picture: <div className="judged"><Claim /><div className="cards few"><Card c={E1} /><Card c={E2} /></div></div>,
  },
  {
    id: "matrix", group: "Verify", name: "Evidence matrix", title: "One paper, one position",
    text: "Two passages from the same paper are still one voice. The matrix shows each paper’s position, its evidence and its pages.",
    picture: (
      <div className="sheet matrix-sheet">
        <table className="tour-matrix">
          <thead><tr><th>Paper</th><th>Position</th><th>Evidence</th><th>Page</th></tr></thead>
          <tbody>
            <tr><td>Attention Is All You Need</td><td><Verdict tone="ok">Supports</Verdict></td><td><Chip>E1</Chip> <Chip>E2</Chip></td><td>5, 9</td></tr>
            <tr><td>Another paper in the project</td><td>No position</td><td>None</td><td>–</td></tr>
          </tbody>
        </table>
      </div>
    ),
  },
  {
    id: "verdict", group: "Verify", name: "Verdict", title: "The verdict comes last, with its reasons",
    text: "It follows from the matrix by fixed rules. Papers that disagree are reported as mixed evidence, never averaged away.",
    note: "Verify Claim is a research preview. Its thresholds are not calibrated yet.",
    picture: (
      <div className="judged">
        <Claim />
        <div className="outcome ruled"><Verdict tone="ok" className="large">Supported</Verdict><p>The paper states 8 heads on page 5 and again in Table 3.</p></div>
        <ul className="others"><li><span>“It was trained on 32 GPUs.”</span><Verdict tone="no">Contradicted</Verdict><small>Page 7 reports 8 GPUs</small></li></ul>
      </div>
    ),
  },
  {
    id: "abstention", group: "Verify", name: "Abstention", title: "When the evidence is missing, it stops",
    text: "If your papers do not contain the answer, you are told so. Nothing is filled in from general knowledge.",
    picture: <div className="judged"><p className="story-q">How accurate was the model on medical images?</p><div className="empty-slot">No passage in this project answers it</div><Verdict tone="wa" className="large">Insufficient evidence</Verdict></div>,
  },
  {
    id: "privacy", group: "Protect", name: "Privacy", title: "It all stays in your workspace",
    text: "Files, passages and searches belong to your account, and the database only returns records you own.",
    note: "Text needed for indexing, answers and verification is sent to the AI services ResearchLens uses.",
    picture: <div className="nest"><p>Your account</p><div><p>Your project</p><div><p>Your papers</p><div className="cards few"><Card c={E1} /><Card c={E2} /></div></div></div></div>,
  },
];
