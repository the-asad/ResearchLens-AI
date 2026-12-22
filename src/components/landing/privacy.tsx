"use client";

import { useState } from "react";

const RINGS = [
  { name: "You", title: "Authenticated workspace", text: "Every page and action checks who you are on the server." },
  { name: "Workspace", title: "Private storage", text: "Your files are stored privately under your account." },
  { name: "Project", title: "Project-scoped retrieval", text: "A question only searches the project you choose." },
  { name: "Papers", title: "Row-level security", text: "The database returns only the records you own." },
  { name: "Evidence search", title: "Owner-scoped cache", text: "Saved search data is kept per owner, not shared." },
];

function Ring({ i, on, pick }: { i: number; on: number; pick: (n: number) => void }) {
  return (
    <div className={`ring${i === RINGS.length - 1 ? " glass" : ""}`} data-on={i === on} style={{ "--i": i } as React.CSSProperties} onPointerOver={(e) => { e.stopPropagation(); if (e.pointerType === "mouse") pick(i); }}>
      <span className="ring-name">{RINGS[i].name}</span>
      {i < RINGS.length - 1 ? <Ring i={i + 1} on={on} pick={pick} /> : (
        <div className="ring-core">
          {[["8 parallel attention layers", "Page 5"], ["Table 3, base row", "Page 9"]].map(([a, b]) => <p key={a}><mark>{a}</mark><span>{b}</span></p>)}
        </div>
      )}
    </div>
  );
}

export function Privacy() {
  const [on, setOn] = useState(4);
  return (
    <section id="privacy" className="privacy" data-scene aria-labelledby="privacy-title">
      <div className="wrap privacy-grid">
        <div>
          <h2 id="privacy-title">Your papers stay inside your workspace.</h2>
          <p className="lede">Five boundaries sit between your material and anyone else.</p>
          <ul className="guards">
            {RINGS.map((r, i) => (
              <li key={r.name}>
                <button type="button" aria-pressed={on === i} onClick={() => setOn(i)} onFocus={() => setOn(i)} onPointerEnter={(e) => e.pointerType === "mouse" && setOn(i)}>
                  <b>{r.title}</b><span>{r.text}</span>
                </button>
              </li>
            ))}
          </ul>
          <p className="quiet">Text needed for indexing, answers and verification is sent to the AI services ResearchLens uses. It is not processed only on your device.</p>
        </div>
        <div className="rings" aria-hidden><Ring i={0} on={on} pick={setOn} /></div>
      </div>
    </section>
  );
}
