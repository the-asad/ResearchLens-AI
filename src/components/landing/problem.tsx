import { Frag, FRAGMENTS } from "./fragments";

/** Why it is hard, one reason for each wave of material (fragments.tsx). */
const HARD = [
  "A useful fact can be buried on page 9.",
  "A number in a table may matter more than the paragraph above it.",
  "A handwritten note may point you back to a paper.",
  "And two statements can disagree.",
];

/**
 * What research is really made of. On wide screens the fragments drawn over this section belong to the next
 * scene (flow.tsx): they join the desk one wave at a time while the copy stays, then gather into a folder. The
 * list here then stays for screen readers. Everywhere else the list is the picture.
 */
export function Problem() {
  return (
    <section id="problem" className="problem" aria-labelledby="problem-title">
      <div className="problem-pin">
        <div className="wrap">
          <div className="problem-copy">
            <h2 id="problem-title">Research is messy.</h2>
            <p>The answer may be in a sentence, a table cell, a caption, a scan or your own handwriting.</p>
            <ul className="hard">{HARD.map((h, i) => <li key={h} data-n={i + 1}>{h}</li>)}</ul>
          </div>
          <ul className="scatter">
            {FRAGMENTS.map((f) => (
              <li key={f.id} className={`on-${f.id}`}>
                <div aria-hidden><Frag f={f} /></div>
                <p className="why"><b>{f.name}</b> {f.why}</p>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
