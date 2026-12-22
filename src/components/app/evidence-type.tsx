import { cn } from "@/lib/utils";

/**
 * The kinds of evidence, one glyph each, used wherever a passage or a document's contents are described.
 * Keys cover both vocabularies the app stores: content types (Research Chat) and modalities (Verify Claim).
 */
type Kind = "text" | "table" | "figure" | "scan" | "note" | "equation";
const KIND: Record<string, { kind: Kind; label: string }> = {
  text: { kind: "text", label: "Text" },
  prose: { kind: "text", label: "Text" },
  table: { kind: "table", label: "Table" },
  figure: { kind: "figure", label: "Figure caption" },
  figure_caption: { kind: "figure", label: "Figure caption" },
  graph: { kind: "figure", label: "Graph caption" },
  equation: { kind: "equation", label: "Equation" },
  ocr_text: { kind: "scan", label: "Scanned page (OCR)" },
  ocr: { kind: "scan", label: "Scanned page (OCR)" },
  handwritten_note: { kind: "note", label: "Handwritten note (OCR)" },
  image_note: { kind: "note", label: "Image note" },
  note: { kind: "note", label: "Your note" },
};
const GLYPH: Record<Kind, string> = {
  text: "M3 4h10M3 8h10M3 12h6",
  table: "M2.500 3.500h11v9h-11zM2.500 6.500h11M6.500 3.500v9",
  figure: "M2.500 2.500h11v7.500h-11zM5 8l2.200-2.500L9 7.500l1.300-1.300L12 8M4 13.300h8",
  scan: "M2.500 5.500v-3h3M10.500 2.500h3v3M13.500 10.500v3h-3M5.500 13.500h-3v-3M5 8h6",
  note: "m3 13 .8-3L11 2.800l2.200 2.200L6 12.200zM9.500 4.300l2.200 2.200",
  equation: "M3 5.500h6M6 2.500v6M10 10l3.500 3.500m0-3.500L10 13.500",
};

export const evidenceKind = (type: string | null | undefined) => KIND[type ?? "text"] ?? { kind: "text" as Kind, label: type ?? "Text" };

export function EvidenceGlyph({ type, className }: { type: string | null | undefined; className?: string }) {
  return <svg viewBox="0 0 16 16" className={cn("size-4 shrink-0", className)} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={GLYPH[evidenceKind(type).kind]} /></svg>;
}

export function EvidenceType({ type, children }: { type: string | null | undefined; children?: React.ReactNode }) {
  return <span className="ev-type"><EvidenceGlyph type={type} />{evidenceKind(type).label}{children}</span>;
}
