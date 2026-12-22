"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { CARDS, type EvidenceCard } from "./evidence";
import { Frag, FRAGMENTS } from "./fragments";
import { prefersReducedMotion } from "./motion";
import { HeadsQuote, Lines, Sheet, Verdict } from "./parts";

const QUESTION = "How many attention heads does the base Transformer use?";
const ANSWER = "The base model uses 8 parallel attention heads.";

/** Pinned on wide screens: matches the media query in story.css. */
const pinned = () => window.matchMedia("(min-width: 960px) and (min-height: 640px) and (prefers-reduced-motion: no-preference)").matches;

export function Card({ c }: { c: EvidenceCard }) {
  return (
    <div className={`ev ev-${c.type.toLowerCase()}`} data-hit={c.hit}>
      {c.hit && <span className="chip">{c.hit}</span>}
      <div>
        {c.type === "Note" ? <p className="hand">{c.text}</p>
          : c.type === "Scan" ? <Lines w={[94, 100, 86, 97, 92, 60]} />
          : c.type === "Table" ? <><p className="ev-q">Table 3, base row</p><p className="mini-row"><span><i>N</i> 6</span><span><mark><i>h</i> 8</mark></span><span><i>d<sub>k</sub></i> 64</span></p></>
          : <><p className="ev-q">{c.hit ? <mark>{c.text}</mark> : c.text}</p>{c.type === "Text" && <Lines w={[100, 93, 58]} />}</>}
      </div>
      <p className="ev-meta"><span>{c.page ? `Page ${c.page}` : "Your note"}{c.section && `, ${c.section}`}</span><span>{c.type}</span></p>
    </div>
  );
}

const hit = (id: "E1" | "E2") => CARDS.find((c) => c.hit === id)!;

/** Two more claims, so all three common outcomes are visible at once. */
function OtherClaims() {
  return (
    <ul className="others">
      <li><span>“It was trained on 32 GPUs.”</span><Verdict tone="no">Contradicted</Verdict><small>Page 7 reports 8 GPUs</small></li>
      <li><span>“It was tested on speech.”</span><Verdict tone="wa">Insufficient evidence</Verdict><small>No speech result in the paper</small></li>
    </ul>
  );
}

export function PageFive({ className = "" }: { className?: string }) {
  return (
    <Sheet className={`page-five ${className}`} page="5">
      <p className="paper-h">3.2.2&ensp;Multi-Head Attention</p>
      <Lines w={[100, 95]} />
      <p className="paper-p"><mark><HeadsQuote /></mark></p>
      <Lines w={[97, 100, 62]} />
    </Sheet>
  );
}

export function Folder({ children }: { children?: ReactNode }) {
  return (
    <div className="file">
      <div className="file-back" />
      <div className="file-in">{children}</div>
      <div className="file-front"><p>Transformer reading</p><small>One private project</small></div>
    </div>
  );
}

/* The finished picture of each step: what phones, tablets and reduced motion show, one after another. */
const STEPS: { name: string; text: string; long: string; still: ReactNode }[] = [
  { name: "Upload", text: "Papers and notes go into one project.", long: "Add PDFs, or photos of your notes. They go into one private project.", still: <Folder><Sheet><p className="pdf-title">Attention Is All You Need</p><Lines w={[90, 100, 80]} /></Sheet><p className="hand">compare with Table 3</p></Folder> },
  { name: "Understand", text: "Each kind of content is recognised.", long: "Paragraphs, tables, captions, scanned pages and handwriting are recognised for what they are.", still: <div className="kinds">{FRAGMENTS.filter((f) => f.tag).map((f) => <div key={f.id}><Frag f={f} /><p className="tag"><b>{f.tag![0]}</b><span>{f.tag![1]}</span></p></div>)}</div> },
  { name: "Structure", text: "Every piece keeps its page and section.", long: "The material becomes evidence cards. Each one keeps its paper, page, section and source type.", still: <div className="cards">{CARDS.map((c) => <Card key={c.id} c={c} />)}</div> },
  { name: "Retrieve", text: "Evidence that fits the question comes forward.", long: "You ask a question. Unrelated cards step back, and the ones that fit come forward.", still: <><p className="story-q">{QUESTION}</p><div className="cards few">{[hit("E1"), hit("E2")].map((c) => <Card key={c.id} c={c} />)}</div></> },
  { name: "Reason", text: "The answer is written from that evidence.", long: "The answer is written only from those passages.", still: <div className="reasoned"><div className="cards few">{[hit("E1"), hit("E2")].map((c) => <Card key={c.id} c={c} />)}</div><p className="story-a">{ANSWER} <span className="chip">E1</span> <span className="chip">E2</span></p></div> },
  { name: "Verify", text: "Claims are held against the evidence.", long: "A claim is placed beside the evidence before any verdict appears.", still: <div className="judged"><p className="story-q">“The base model uses 8 attention heads.”</p><Card c={hit("E1")} /><div className="outcome ruled"><Verdict tone="ok" className="large">Supported</Verdict><OtherClaims /></div></div> },
  { name: "Cite", text: "The answer leads back to its page.", long: "Every citation opens the exact page, with the sentence it rests on.", still: <><p className="story-a">{ANSWER} <span className="chip">E1</span></p><span className="down" /><PageFive /></> },
];
const N = STEPS.length;

/**
 * One continuous scene. The materials scattered over the section above gather into a project folder, are
 * recognised, become evidence cards, answer a question, test a claim and lead back to page 5: the same
 * objects all the way. Wide screens: a sticky stage that ordinary scrolling moves forwards and backwards.
 * Phones, tablets and reduced motion: seven finished pictures in reading order.
 */
export function Flow() {
  const [stage, setStage] = useState(0);
  const track = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0;
    const update = () => {
      raf = 0;
      const el = track.current;
      if (!el || !pinned()) return;
      const r = el.getBoundingClientRect();
      const vh = window.innerHeight;
      const problem = document.getElementById("problem");
      const reach = problem ? problem.offsetHeight / vh : 1;
      // How far below its place the stage still is: the materials are lifted by as much, so they lie on the
      // problem section and stay there while it is held.
      const lift = Math.max(0, Math.min(reach, r.top / vh));
      // 1 while they are scattered, 0 once they are in the folder.
      const away = Math.min(1, lift);
      el.style.setProperty("--lift", String(lift));
      el.style.setProperty("--away", String(away));
      const wave = String(Math.max(0, Math.min(4, Math.floor(((reach - r.top / vh) / Math.max(0.01, reach - 1)) * 5.4))));
      el.dataset.wave = wave;
      if (problem) problem.dataset.wave = wave;
      el.dataset.gather = away > 0 ? "true" : "false";
      const p = -r.top / Math.max(1, r.height - window.innerHeight);
      setStage(Math.max(0, Math.min(N - 1, Math.floor(p * N))));
    };
    const queue = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    queue();
    window.addEventListener("scroll", queue, { passive: true });
    window.addEventListener("resize", queue);
    return () => {
      window.removeEventListener("scroll", queue);
      window.removeEventListener("resize", queue);
      cancelAnimationFrame(raf);
    };
  }, []);

  const choose = (i: number) => {
    const el = track.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    window.scrollTo({ top: window.scrollY + r.top + ((i + 0.5) / N) * (r.height - window.innerHeight), behavior: prefersReducedMotion() ? "auto" : "smooth" });
  };

  return (
    <section id="how" className="flow" data-stage={stage} aria-labelledby="how-title">
      <div ref={track} className="flow-track">
        <div className="flow-pin">
          <div className="wrap flow-inner">
            <h2 id="how-title">The same papers, turned into evidence you can check.</h2>
            <div className="stage" aria-hidden>
              <div className="file-back" />
              {FRAGMENTS.map((f) => (
                <Frag key={f.id} f={f}>
                  <p className="why"><b>{f.name}</b> {f.why}</p>
                  {f.tag && <p className="tag"><b>{f.tag[0]}</b><span>{f.tag[1]}</span></p>}
                </Frag>
              ))}
              <div className="file-front"><p>Transformer reading</p><small>One private project</small></div>
              {CARDS.map((c, i) => (
                <div key={c.id} className={`slot${c.hit ? ` slot-${c.hit}` : ""}`} style={{ "--c": i % 6, "--l": Math.floor(i / 6), "--i": i } as React.CSSProperties}><Card c={c} /></div>
              ))}
              <p className="at at-question story-q">{QUESTION}</p>
              <svg className="joins" viewBox="0 0 100 100" preserveAspectRatio="none"><path pathLength={1} d="M20.5 23H30Q32 23 32 28V45Q32 50 34 50H42" /><path pathLength={1} d="M20.5 77H30Q32 77 32 72V55Q32 50 34 50H42" /></svg>
              <p className="at at-answer story-a glass">{ANSWER} <span className="chip">E1</span> <span className="chip">E2</span></p>
              <p className="at at-claim story-q">“The base model uses 8 attention heads.”</p>
              <div className="at at-verdict outcome ruled"><Verdict tone="ok" className="large">Supported</Verdict><OtherClaims /></div>
              <p className="at at-cited story-a">{ANSWER} <span className="chip">E1</span></p>
              <svg className="joins back" viewBox="0 0 100 100" preserveAspectRatio="none"><path pathLength={1} d="M37 50H53" /></svg>
              <PageFive className="at at-page" />
            </div>
            <div className="steps">
            <span className="steps-line" aria-hidden><span style={{ "--p": stage / (N - 1) } as React.CSSProperties} /></span>
            <ol>
              {STEPS.map((s, i) => (
                <li key={s.name} data-state={i === stage ? "on" : i < stage ? "done" : "next"}>
                  <button type="button" aria-current={i === stage ? "step" : undefined} onClick={() => choose(i)}>
                    <span className="name">{s.name}</span>
                    <span className="text">{s.text}</span>
                  </button>
                  <div className="still">
                    <h3>{s.name}</h3>
                    <p>{s.long}</p>
                    <div className="still-pic" aria-hidden>{s.still}</div>
                  </div>
                </li>
              ))}
            </ol>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
