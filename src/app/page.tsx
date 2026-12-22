import Link from "next/link";
import { Backdrop } from "@/components/app/backdrop";
import { Abstain } from "@/components/landing/abstain";
import { Ask } from "@/components/landing/ask";
import { Flow } from "@/components/landing/flow";
import { Footer } from "@/components/landing/footer";
import { Hero } from "@/components/landing/hero";
import { SceneController } from "@/components/landing/motion";
import { HeadsQuote, Lines, Sheet, Verdict } from "@/components/landing/parts";
import { Privacy } from "@/components/landing/privacy";
import { Problem } from "@/components/landing/problem";
import { SiteHeader } from "@/components/landing/site-header";
import { System } from "@/components/landing/system";
import { Trace } from "@/components/landing/trace";
import { Verify } from "@/components/landing/verify";
import { Explore, Workspace } from "@/components/landing/workspace";
import "@/components/landing/home.css";
import "@/components/landing/story.css";
import "@/components/landing/scenes.css";

/*
 * Public homepage: one marked sentence, followed from a messy desk to a citation that opens its page, on the
 * same desk the workspace uses.
 * Every capability shown is implemented (docs/PROJECT-STATUS.md). Examples quote "Attention Is All You Need"
 * and are illustrations: no API calls, metrics, customers or testimonials.
 */
export default function LandingPage() {
  return (
    <div className="home">
      <Backdrop />
      <a href="#main" className="skip">Skip to content</a>
      <SceneController />
      <SiteHeader />
      <main id="main" tabIndex={-1}>
        <Hero />
        <Problem />
        <Flow />
        <Ask />
        <Verify />
        <Abstain />
        <Trace />
        <Workspace />
        <Uses />
        <Privacy />
        <System />
        <Explore />
        <Questions />
        <Start />
      </main>
      <Footer />
    </div>
  );
}

function Uses() {
  const uses = [
    { title: "Literature review", text: "Ask one question across the papers you select, and see which ones speak to it.", demo: <><span className="chip">Paper A, page 5</span> <span className="chip">Paper B, page 2</span></> },
    { title: "Thesis and report writing", text: "Find the page behind a statement before you cite it.", demo: <span className="demo-paper"><mark>8 parallel attention layers</mark> (page 5)</span> },
    { title: "Claim checking", text: "See whether your papers support or contradict a statement.", demo: <Verdict tone="no">Contradicted, page 7</Verdict> },
    { title: "Finding evidence", text: "Look for the passage, table row or caption, not the whole document.", demo: <span className="demo-paper">Table 3, base row: <mark><i>h</i> 8</mark></span> },
    { title: "Research notes", text: "Keep photos of your notes beside the papers they refer to.", demo: <span className="hand" aria-hidden>compare with Table 3</span> },
    { title: "Questions across several papers", text: "Each paper keeps its own evidence, so a disagreement stays visible.", demo: <span className="demo-pair"><Verdict tone="ok">Paper A</Verdict><Verdict tone="no">Paper B</Verdict></span> },
  ];
  return (
    <section id="uses" className="uses" aria-labelledby="uses-title">
      <div className="wrap uses-grid">
        <div className="uses-head"><h2 id="uses-title">For the work around the paper.</h2><p className="lede">Small jobs that usually mean opening every PDF again.</p></div>
        <ul className="slab">
          {uses.map((u) => (
            <li key={u.title}>
              <div><h3>{u.title}</h3><p>{u.text}</p></div>
              <div className="demo">{u.demo}</div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** The limits, stated before anyone uploads anything (docs/PROJECT-STATUS.md). */
function Questions() {
  const items = [
    { q: "What can I add?", a: "PDF papers up to 50 MB, and photos or screenshots of notes up to 15 MB." },
    { q: "What happens to figures?", a: "Their captions are indexed and can be cited. The pictures themselves are not interpreted." },
    { q: "Can it read scans and handwriting?", a: "Yes, with text recognition, and handwriting is sometimes misread. Passages read from an image say so." },
    { q: "Can an answer still be wrong?", a: "Yes. That is why every statement carries its passage and its page: check the ones you rely on." },
    { q: "How final is a verdict?", a: "Verify Claim is a research preview. Its thresholds are still to be calibrated, so treat a verdict as a reading aid." },
    { q: "Where does my text go?", a: "Papers are stored privately under your account. Text needed for indexing, answers and verification is sent to the AI services ResearchLens uses." },
  ];
  return (
    <section id="questions" className="questions" aria-labelledby="questions-title">
      <div className="wrap">
        <h2 id="questions-title">Before you bring your papers.</h2>
        <dl className="slab">{items.map((i) => <div key={i.q}><dt>{i.q}</dt><dd>{i.a}</dd></div>)}</dl>
      </div>
    </section>
  );
}

function Start() {
  return (
    <section id="start" className="start" aria-labelledby="start-title">
      <div className="wrap start-grid">
        <div className="start-card glass">
          <h2 id="start-title">Start with one paper.</h2>
          <p>Upload it. Ask something. Follow the answer back to its source.</p>
          <div className="actions">
            <Link href="/signup" className="btn primary">Start researching</Link>
            <Link href="/login" className="btn quiet">Sign in</Link>
          </div>
        </div>
        <Sheet className="start-sheet" page="5">
          <p className="paper-h">3.2.2&ensp;Multi-Head Attention</p>
          <Lines w={[100, 94, 98, 71]} />
          <p className="paper-p"><mark><HeadsQuote /></mark> <span className="chip">E1</span></p>
          <Lines w={[98, 100, 90, 96, 100, 93, 60]} />
          <span className="page-tab" aria-hidden>p. 5</span>
        </Sheet>
      </div>
    </section>
  );
}
