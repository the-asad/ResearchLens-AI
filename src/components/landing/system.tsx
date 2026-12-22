"use client";

import { useState } from "react";

const NODES = [
  { name: "Papers", text: "PDFs and photos of notes, stored privately.", tech: "Supabase Storage" },
  { name: "Document intelligence", text: "Text, tables, captions and scanned pages are read. Figure images are kept to view, not interpreted.", tech: "pdf.js, Docling" },
  { name: "Evidence", text: "Passages, table rows and captions that never lose their paper, page and section.", tech: "Postgres" },
  { name: "Index", text: "Passages become searchable by meaning.", tech: "Gemini embeddings, pgvector" },
  { name: "Retrieval", text: "The best passages are found inside your chosen project.", tech: "Document-aware ranking" },
  { name: "Validation", text: "A citation must point to a passage that was really retrieved.", tech: "Server-side checks" },
];

/** Papers to outputs. Meaning first; the technology is one tap away. */
export function System() {
  const [on, setOn] = useState(5);
  return (
    <section id="system" className="system" data-scene aria-labelledby="system-title">
      <div className="wrap system-grid" data-progress>
        <h2 id="system-title">Every step leaves something you can check.</h2>
        <ol className="nodes">
          {NODES.map((n, i) => (
            <li key={n.name} style={{ "--i": i } as React.CSSProperties}>
              <button type="button" aria-pressed={on === i} onClick={() => setOn(i)} onFocus={() => setOn(i)} onPointerEnter={(e) => e.pointerType === "mouse" && setOn(i)}>{n.name}</button>
            </li>
          ))}
        </ol>
        <p className="node-text" aria-live="polite"><span>{NODES[on].text}</span> <span className="quiet">{NODES[on].tech}</span></p>
        <div className="outputs">
          <svg viewBox="0 0 90 200" preserveAspectRatio="none" aria-hidden><path d="M0 100H22Q36 100 36 86V54Q36 40 50 40H90M22 100Q36 100 36 114V146Q36 160 50 160H90" vectorEffect="non-scaling-stroke" /></svg>
          <div className="slab"><h3>Research Chat</h3><p>Answers with page citations</p></div>
          <div className="slab"><h3>Verify Claim</h3><p>Verdicts from an evidence matrix</p></div>
        </div>
      </div>
    </section>
  );
}
