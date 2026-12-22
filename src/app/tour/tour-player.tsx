"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, RotateCcw } from "lucide-react";
import { STEPS } from "./steps";

const GROUPS = [...new Set(STEPS.map((s) => s.group))];
const LAST = STEPS.length - 1;

/** Nothing plays by itself: the reader moves, and each step draws its picture once. */
export function TourPlayer() {
  const [i, setI] = useState(0);
  const [take, setTake] = useState(0);
  const stage = useRef<HTMLDivElement>(null);
  const step = STEPS[i];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const move = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      if (!move) return;
      e.preventDefault();
      setI((n) => Math.max(0, Math.min(LAST, n + move)));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const pick = (n: number) => {
    setI(n);
    // On phones the list is below the picture, so bring the chosen step back into view.
    if (stage.current && stage.current.getBoundingClientRect().top < 0) stage.current.scrollIntoView({ block: "start" });
  };

  return (
    <section className="wrap player" aria-labelledby="tour-title">
      <h1 id="tour-title">From a paper to a verdict, in thirteen steps.</h1>
      <div className="player-grid">
        <div ref={stage} className="player-stage">
          <div className="player-text" aria-live="polite" aria-atomic="true">
            <p className="quiet">Step {i + 1} of {STEPS.length}: {step.name}</p>
            <h2>{step.title}</h2>
            <p className="player-lede">{step.text}</p>
            {step.note && <p className="quiet">{step.note}</p>}
          </div>
          {/* The words above say what the picture shows. */}
          <div key={`${step.id}-${take}`} className="picture" data-step={step.id} aria-hidden inert>{step.picture}</div>
          <div className="controls">
            {/* aria-disabled, not disabled: keyboard focus must not vanish at either end. */}
            <button type="button" className="btn quiet" aria-disabled={i === 0} onClick={() => i > 0 && setI(i - 1)}><ArrowLeft aria-hidden />Previous</button>
            <button type="button" className="btn quiet replay" onClick={() => setTake(take + 1)}><RotateCcw aria-hidden />Replay<span className="sr-only"> this step</span></button>
            {i < LAST
              ? <button type="button" className="btn primary" onClick={() => setI(i + 1)}>Next<ArrowRight aria-hidden /></button>
              : <Link href="/signup" className="btn primary">Start researching</Link>}
          </div>
          <p className="quiet keys">You can also use the left and right arrow keys.</p>
        </div>
        <nav className="player-nav" aria-label="Tour steps">
          {GROUPS.map((g) => (
            <div key={g}>
              <p>{g}</p>
              <ol>
                {STEPS.map((s, n) => s.group === g && (
                  <li key={s.id}><button type="button" aria-current={n === i ? "step" : undefined} data-done={n < i} onClick={() => pick(n)}>{s.name}</button></li>
                ))}
              </ol>
            </div>
          ))}
        </nav>
      </div>
    </section>
  );
}
