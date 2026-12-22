"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SAYS } from "@/components/app/examples";
import { saveDraft, type DraftKind } from "@/lib/draft";
import { OPENERS, type ClaimExample } from "@/lib/guide-types";

/** Start from a question or a claim. Both open their page with the text written in; nothing is sent here. */
export function TryDesk({ projectId, projectName, questions, claims }: { projectId: string; projectName: string; questions: string[]; claims: ClaimExample[] }) {
  return (
    <section className="desk-section" aria-labelledby="try-title">
      <div className="desk-head"><div><h2 id="try-title" className="desk-title">Try ResearchLens</h2><p>Write here and carry on in the full page. It searches {projectName}.</p></div></div>
      <div className="try">
        <TryCard kind="chat" projectId={projectId} title="Ask a question" label="Your question" placeholder="What do I want to find out?" max={1000} cta="Open in Research Chat" examples={(questions.length ? questions : OPENERS).slice(0, 3).map((q) => ({ text: q }))} />
        <TryCard kind="verify" projectId={projectId} title="Check a claim" label="The claim" placeholder="What statement do I want to test?" max={600} cta="Open in Verify Claim" examples={claims.map((c) => ({ text: c.claim, note: SAYS[c.says].short }))} />
      </div>
    </section>
  );
}

function TryCard({ kind, projectId, title, label, placeholder, max, cta, examples }: { kind: DraftKind; projectId: string; title: string; label: string; placeholder: string; max: number; cta: string; examples: { text: string; note?: string }[] }) {
  const [text, setText] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  const router = useRouter();
  const go = () => {
    if (text.trim()) saveDraft(kind, text.trim());
    router.push(`/${kind}?project=${projectId}`);
  };
  return (
    <form className="slab try-card" onSubmit={(e) => { e.preventDefault(); go(); }}>
      <h3>{title}</h3>
      <label htmlFor={`try-${kind}`} className="sr-only">{label}</label>
      <textarea ref={field} id={`try-${kind}`} rows={2} maxLength={max} value={text} placeholder={placeholder} onChange={(e) => setText(e.target.value)} className="well"
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); go(); } }} />
      {examples.length > 0 && <ul className="chips" aria-label="Examples">{examples.map((x) => <li key={x.text}><button type="button" className="chip" onClick={() => { setText(x.text); field.current?.focus(); }}>{x.text}{x.note && <em>{x.note}</em>}</button></li>)}</ul>}
      <Button type="submit" size="lg" className="mt-auto self-start">{cta}<ArrowRight className="size-4" aria-hidden /></Button>
    </form>
  );
}
