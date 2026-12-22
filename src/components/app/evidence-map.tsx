import { plural } from "@/lib/document-view";
import type { MapData } from "@/lib/guide-types";

const MAX = 30;

/**
 * A paper turned into evidence: one column per page, one slip per stored passage, coloured by type. A
 * column opens the paper at that page. Long papers group neighbouring pages so columns stay readable.
 */
export function EvidenceMap({ documentId, title, map }: { documentId: string; title: string; map: MapData }) {
  const span = Math.ceil(map.length / MAX);
  const cols = Array.from({ length: Math.ceil(map.length / span) }, (_, i) => ({ from: i * span + 1, to: Math.min((i + 1) * span, map.length), types: map.slice(i * span, (i + 1) * span).flat() }));
  const total = map.reduce((n, p) => n + p.length, 0);
  const most = cols.reduce((a, b) => (b.types.length > a.types.length ? b : a));
  const name = (c: { from: number; to: number }) => (c.from === c.to ? `Page ${c.from}` : `Pages ${c.from}–${c.to}`);
  return (
    <div className="emap">
      <p className="sr-only">{`${plural(total, "passage")} across ${plural(map.length, "page")} of ${title}. ${name(most)} has the most, ${most.types.length}.`}</p>
      <div className="emap-cols" aria-hidden>
        {cols.map((c, i) => (
          <a key={c.from} tabIndex={-1} href={`/documents/${documentId}/file#page=${c.from}`} target="_blank" rel="noopener noreferrer" style={{ "--c": i } as React.CSSProperties}>
            <span className="emap-tip">{name(c)}, {plural(c.types.length, "passage")}</span>
            <span className="emap-stack">{c.types.map((t, j) => <i key={j} data-type={t} />)}</span>
            <span className="emap-page">{i === 0 || i === cols.length - 1 || (c.from % 5 === 0 && cols.length - i > 2) ? c.from : ""}</span>
          </a>
        ))}
      </div>
    </div>
  );
}
