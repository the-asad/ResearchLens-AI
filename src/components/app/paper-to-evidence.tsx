import { EvidenceGlyph } from "./evidence-type";

/** How a paper becomes evidence: one sheet, then passages that each keep their page. Used on empty screens. */
export function PaperToEvidence() {
  return (
    <div className="p2e">
      <span className="paper p2e-page" aria-hidden>
        {[60, 100, 92, 100, 70, 100, 96, 45].map((w, i) => <span key={i} data-mark={i === 2 || i === 5 || undefined} style={{ width: `${w}%` }} />)}
      </span>
      <svg viewBox="0 0 90 120" className="p2e-thread" aria-hidden><path d="M0 40h34c8 0 8-22 16-22h40M0 60h90M0 80h34c8 0 8 22 16 22h40" /></svg>
      <ul>
        <li className="paper"><EvidenceGlyph type="text" />Text passages</li>
        <li className="paper"><EvidenceGlyph type="table" />Tables, rows kept</li>
        <li className="paper"><EvidenceGlyph type="figure" />Figure captions</li>
      </ul>
    </div>
  );
}
