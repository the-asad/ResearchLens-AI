import { NEAR } from "@/components/app/lessons/content";
import { Verdict } from "./parts";

/** A search line that passes what comes closest, and stops. It never reaches an answer. */
export function Abstain() {
  return (
    <section id="abstain" className="abstain" aria-labelledby="abstain-title">
      <div className="wrap">
        <h2 id="abstain-title">Sometimes the most trustworthy answer is no answer.</h2>
        <div className="halt" data-progress>
          <p className="halt-q">How well does the Transformer recognise speech?</p>
          <div className="halt-run">
            <span className="halt-line" aria-hidden /><span className="halt-stop" aria-hidden /><span className="halt-rest" aria-hidden />
            <ol>
              {NEAR.map(({ quote, not }, i) => (
                <li key={quote.id} style={{ "--i": i } as React.CSSProperties}>
                  <div className="sheet"><p className="halt-src"><span>{quote.heading}</span><span>Page {quote.page}</span></p><p>{quote.quote}</p></div>
                  <p className="halt-not">{not}</p>
                </li>
              ))}
            </ol>
          </div>
          <div className="halt-end">
            <div className="outcome" data-tone="wa"><Verdict tone="wa" className="large">Insufficient evidence</Verdict><p>Your papers do not answer this question.</p></div>
            <p className="halt-empty">No answer is written</p>
          </div>
        </div>
        <p className="abstain-say">ResearchLens does not fill missing evidence with model memory.</p>
      </div>
    </section>
  );
}
