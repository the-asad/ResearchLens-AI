import { Suspense, type ReactNode } from "react";
import type { Metadata } from "next";
import { Stories } from "@/components/app/lessons/story";
import { HeadsQuote, Lines, Sheet, Verdict } from "@/components/landing/parts";
import { PassageMap } from "@/components/landing/workspace";
import { AuthForm } from "../auth-form";
import { BackToForm, FolderDrawing, PageFive, PrivateSection } from "../shared";

export const metadata: Metadata = { title: "Create account" };

/* Examples quote Vaswani et al. (2017). Each step is something the workspace does; none is timed or automatic. */
const FIRST: { name: string; text: string; art: ReactNode }[] = [
  { name: "Create your workspace", text: "Name, email and password. It is private to your account.", art: <div className="f-space slab"><i /><span><b /><b /><b /></span><p>Your workspace</p></div> },
  { name: "Create a project", text: "One folder for one research question.", art: <FolderDrawing empty /> },
  { name: "Upload a paper", text: "A PDF up to 50 MB, or a photo of your notes.", art: <div className="f-drop slab"><Sheet><b>Attention Is All You Need</b><Lines w={[100, 88, 94]} /></Sheet><p>attention-is-all-you-need.pdf</p></div> },
  { name: "Let ResearchLens structure the evidence", text: "Text, tables and captions become passages that keep their page.", art: <div className="f-map slab"><PassageMap /></div> },
  { name: "Ask your first question", text: "The answer is written only from passages that were found.", art: <div className="a-qa"><p className="slab">How many attention heads does the base Transformer use?</p><p className="glass">8 parallel attention heads. <span className="chip">E1</span></p></div> },
  { name: "Follow the citation", text: "E1 opens page 5, where the sentence stands.", art: <PageFive /> },
];

export default function SignupPage() {
  return (
    <>
      <div className="wrap auth-first">
        <div id="auth-form" className="auth-form slab" tabIndex={-1}><Suspense><AuthForm mode="signup" /></Suspense></div>
        {/* An empty folder becoming a place to work, in the order it really happens. */}
        <div className="auth-pic signup-pic" aria-hidden>
          <ol className="grow">
            <li><p>New workspace</p><div className="grow-space glass"><i /><span>Private to your account</span></div></li>
            <li><p>First project</p><div className="grow-folder"><b>Transformer reading</b></div></li>
            <li><p>Upload paper</p><div className="grow-papers"><Sheet><b>Attention Is All You Need</b><Lines w={[100, 88]} /></Sheet><span className="hand">and your notes</span></div></li>
            <li><p>Evidence ready</p><div className="grow-evidence"><span data-type="text"><mark>8 parallel attention layers</mark><i>Page 5</i></span><span data-type="table">base <mark>h 8</mark><i>Page 9, table</i></span><span data-type="figure">Figure 2 caption<i>Page 4</i></span></div></li>
          </ol>
        </div>
      </div>

      <section className="a-scene" data-scene aria-labelledby="get-title">
        <div className="wrap">
          <h2 id="get-title">What your workspace gives you</h2>
          <div className="a-get">
            <div className="slab s1"><h3>Answers with their pages</h3><p>Every statement carries the passage it rests on.</p><Sheet><mark><HeadsQuote /></mark><small>E1, page 5</small></Sheet></div>
            <div className="slab s2"><h3>Verdicts you can inspect</h3><p>Say you read that it was “trained on 32 GPUs”. The paper gets the last word.</p><div className="outcome" data-tone="no"><Verdict tone="no">Contradicted</Verdict><small>Page 7 reports 8 GPUs</small></div></div>
            <div className="slab s3"><h3>An honest “no answer”</h3><p>If your papers do not say, you are told so. Nothing is filled in.</p><div className="outcome" data-tone="wa"><Verdict tone="wa">Insufficient evidence</Verdict><small>No answer is written</small></div></div>
          </div>
          <p className="quiet a-note">Illustrations. Verify Claim is a research preview and its calibration is pending.</p>
        </div>
      </section>

      <section className="a-scene" aria-labelledby="first-title">
        <Stories />
        <div className="wrap">
          <h2 id="first-title">Your first five minutes</h2>
          <p className="lede">Six steps, from an empty desk to a sentence you can cite. How long a paper takes to structure depends on its length.</p>
          <div className="first" data-story>
            <span className="first-line" aria-hidden><i data-line /></span>
            <ol>{FIRST.map((s, i) => <li key={s.name} data-at={i}><div className="first-text"><span className="first-n" aria-hidden>{i + 1}</span><h3>{s.name}</h3><p>{s.text}</p></div><div className="first-art" aria-hidden>{s.art}</div></li>)}</ol>
          </div>
        </div>
      </section>

      <PrivateSection />
      <BackToForm title="Start with one paper." text="Upload it, ask something, and follow the answer back to its source." label="Create your workspace" field="displayName" />
    </>
  );
}
