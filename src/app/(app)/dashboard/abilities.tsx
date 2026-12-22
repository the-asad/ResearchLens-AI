import Link from "next/link";
import { CircleCheck } from "lucide-react";
import { pageText, pageWord, type Demo } from "@/lib/guide-types";

/** Four things the product does, each shown by the objects it does them with. */
export function Abilities({ demo, projectId }: { demo: Demo; projectId?: string }) {
  const { e1 } = demo;
  const to = (page: string) => (projectId ? `/${page}?project=${projectId}` : `/${page}`);
  return (
    <section className="desk-section" aria-labelledby="can-title">
      <div className="desk-head"><div><h2 id="can-title" className="desk-title">What ResearchLens can do</h2><p>Four prepared examples. None of them is a live result.</p></div></div>
      <ul className="can">
        <li className="slab can-ask" data-scene>
          <div className="can-pic" aria-hidden>
            <span className="can-bubble" style={{ "--i": 0 } as React.CSSProperties}>How many attention heads?</span>
            <span className="paper can-slip" style={{ "--i": 1 } as React.CSSProperties}><span className="eid">E1</span><span>{e1.quote}</span></span>
            <span className="can-answer" style={{ "--i": 2 } as React.CSSProperties}>8 parallel heads. <span className="eid" data-on="true">E1</span></span>
          </div>
          <h3><Link href={to("chat")}>Ask</Link></h3><p>A question finds its evidence first, and the answer is written from it.</p>
        </li>
        <li className="slab can-trace" data-scene>
          <div className="can-pic" aria-hidden>
            <span className="eid can-chip" data-on="true" style={{ "--i": 0 } as React.CSSProperties}>E1</span>
            <svg viewBox="0 0 90 80" fill="none"><path pathLength="1" d="M0 16h28c14 0 14 44 28 44h34" /></svg>
            <span className="paper can-page" style={{ "--i": 2 } as React.CSSProperties}><i /><i /><i data-mark /><i /><i /><b>{pageText(e1)}</b></span>
          </div>
          <h3><Link href={projectId ? `/documents?project=${projectId}` : "/documents"}>Trace</Link></h3><p>A citation opens the paper at its page.</p>
        </li>
        <li className="slab can-abstain" data-scene>
          <div className="can-pic" aria-hidden>
            <span className="can-bubble" style={{ "--i": 0 } as React.CSSProperties}>How well does it recognise speech?</span>
            <span className="can-gap" style={{ "--i": 1 } as React.CSSProperties}>The evidence isn’t here.</span>
          </div>
          <h3><Link href={to("chat")}>Abstain</Link></h3><p>When the papers are silent, no answer is invented.</p>
        </li>
        <li className="slab can-verify" data-scene>
          <div className="can-pic" aria-hidden>
            <span className="can-claim" style={{ "--i": 0 } as React.CSSProperties}>“The base model uses 8 attention heads.”</span>
            <span className="can-pair"><span className="paper can-slip" style={{ "--i": 1 } as React.CSSProperties}><span className="eid">E1</span><span>{pageWord(e1)}, text</span></span><span className="paper can-slip" style={{ "--i": 1.4 } as React.CSSProperties}><span className="eid">E2</span><span>{pageWord(demo.e2)}, table</span></span></span>
            <span className="can-seal" style={{ "--i": 3 } as React.CSSProperties}><CircleCheck className="size-6" strokeWidth={1.7} />Supported</span>
          </div>
          <h3><Link href={to("verify")}>Verify</Link></h3><p>A claim meets its evidence, each paper takes a position, and only then is there a verdict.</p>
        </li>
      </ul>
    </section>
  );
}
