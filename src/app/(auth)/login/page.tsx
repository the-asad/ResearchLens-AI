import { Suspense } from "react";
import type { Metadata } from "next";
import { ChatIcon, DocumentsIcon, ProjectsIcon } from "@/components/app/nav-icons";
import { Sheet, Verdict } from "@/components/landing/parts";
import { PassageMap } from "@/components/landing/workspace";
import { AuthForm } from "../auth-form";
import { BackToForm, FolderDrawing, PageFive, PrivateSection } from "../shared";
import { LoginScene } from "./login-scene";

export const metadata: Metadata = { title: "Sign in" };

const STEPS = [
  { name: "Choose a project", text: "Your latest one is waiting where you left it.", icon: <ProjectsIcon /> },
  { name: "Open its papers", text: "See each paper and the passages stored from it.", icon: <DocumentsIcon /> },
  { name: "Ask or verify", text: "Put a question to them, or test a statement.", icon: <ChatIcon /> },
  { name: "Inspect the evidence", text: "Open the page behind any answer or verdict.", icon: <span className="chip">E1</span> },
];

export default function LoginPage() {
  return (
    <>
      <div className="wrap auth-first">
        <div id="auth-form" className="auth-form slab" tabIndex={-1}><Suspense><AuthForm mode="login" /></Suspense></div>
        <LoginScene />
      </div>

      <section className="a-scene" aria-labelledby="after-title">
        <div className="wrap">
          <h2 id="after-title">What happens after you sign in?</h2>
          <ol className="a-flow" data-progress>{STEPS.map((s, i) => <li key={s.name} style={{ "--i": i } as React.CSSProperties}><span className="mock-tile" aria-hidden>{s.icon}</span><h3>{s.name}</h3><p>{s.text}</p></li>)}</ol>
        </div>
      </section>

      <section className="a-scene" data-scene aria-labelledby="organized-title">
        <div className="wrap a-split a-flip">
          <div><h2 id="organized-title">Your research stays organized.</h2><p className="lede">A project is a folder. Its papers stay together, and each one becomes passages that keep their page.</p></div>
          <div className="a-organized slab s4" aria-hidden>
            <FolderDrawing />
            <div><p className="mock-title">Attention Is All You Need</p><p className="mock-facts"><b>51</b> evidence passages</p><PassageMap /></div>
          </div>
        </div>
      </section>

      <section className="a-scene" data-scene aria-labelledby="trace-title">
        <div className="wrap a-split">
          <div><h2 id="trace-title">Answers you can trace.</h2><p className="lede">An answer carries the passage it rests on, and the passage leads to its page.</p></div>
          <div className="a-trace" role="img" aria-label="Illustration: the question How many attention heads does the base Transformer use is answered with 8 parallel attention heads, evidence E1, which opens the highlighted sentence on page 5.">
            <div className="a-qa"><p className="slab s1">How many attention heads does the base Transformer use?</p><p className="glass s3">8 parallel attention heads. <span className="chip">E1</span></p></div>
            <PageFive className="s2" />
          </div>
        </div>
      </section>

      <section className="a-scene" data-scene aria-labelledby="claims-title">
        <div className="wrap a-split a-flip">
          <div><h2 id="claims-title">Claims you can inspect.</h2><p className="lede">You see the evidence and the paper’s position before there is a verdict.</p><p className="quiet a-note">Illustration. Verify Claim is a research preview and its calibration is pending.</p></div>
          <ol className="a-claim slab" aria-label="Example, in the order it is worked out">
            <li className="s1"><span className="quiet">Claim</span><p className="a-claim-text">“The Transformer was trained on 32 GPUs.”</p></li>
            <li className="s2"><span className="quiet">Evidence</span><Sheet><p>We trained our models on one machine with <mark>8 NVIDIA P100 GPUs</mark>.</p><small>Page 7, section 5.2</small></Sheet></li>
            <li className="s2"><span className="quiet">Paper’s position</span><p className="a-position"><span>Attention Is All You Need</span><Verdict tone="no">Contradicts</Verdict></p></li>
            <li className="s3"><span className="quiet">Verdict</span><div className="outcome" data-tone="no"><Verdict tone="no" className="large">Contradicted</Verdict><p>The paper reports 8 GPUs, not 32.</p></div></li>
          </ol>
        </div>
      </section>

      <PrivateSection />
      <BackToForm title="Continue your research." text="Your papers, evidence and projects are where you left them." label="Back to sign in" field="email" />
    </>
  );
}
