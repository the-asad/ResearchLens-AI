import type { DocumentKind, DocumentStatus, Json } from "@/lib/database.types";

/* Display helpers: turn what is stored about a document into plain facts. Reads only; nothing is inferred. */

export type StageState = "done" | "now" | "next" | "failed";
export type Stage = { label: string; state: StageState };

const UNIT_LABEL: Record<string, [string, string]> = {
  text: ["text passage", "text passages"],
  table: ["table", "tables"],
  figure: ["figure caption", "figure captions"],
  graph: ["graph caption", "graph captions"],
  equation: ["equation", "equations"],
  ocr_text: ["scanned passage", "scanned passages"],
  handwritten_note: ["handwritten note", "handwritten notes"],
  image_note: ["image note", "image notes"],
};

const record = (m: unknown) => (m && typeof m === "object" && !Array.isArray(m) ? (m as Record<string, unknown>) : {});

export function passageCount(metadata: Json | unknown) {
  return Number(record(metadata).chunk_count ?? 0) || 0;
}

export function isUploadVerified(metadata: Json | unknown) {
  return typeof record(metadata).verified_at === "string";
}

/** Counts per evidence type, only when they still describe the current index (reprocessing resets it to text). */
function unitCounts(metadata: unknown): Record<string, number> | null {
  const counts = record(record(metadata).unit_counts);
  const entries = Object.entries(counts).filter((e): e is [string, number] => typeof e[1] === "number" && e[1] > 0);
  if (!entries.length || entries.reduce((n, e) => n + e[1], 0) !== passageCount(metadata)) return null;
  return Object.fromEntries(entries);
}

/** What a document is made of, by evidence type. Empty while only its text has been indexed. */
export function evidenceMix(metadata: unknown): { type: string; count: number; label: string }[] {
  const counts = unitCounts(metadata);
  if (!counts) return [];
  return Object.entries(counts).map(([type, count]) => ({ type, count, label: `${count} ${UNIT_LABEL[type]?.[count === 1 ? 0 : 1] ?? type}` }));
}

export function documentStages(doc: { status: DocumentStatus; kind: DocumentKind; processing_metadata: unknown }): Stage[] {
  const { status, kind } = doc;
  const stored: Stage = { label: "Stored", state: status === "pending_upload" ? "now" : "done" };
  const read: StageState = status === "ready" ? "done" : status === "processing" ? "now" : status === "failed" ? "failed" : "next";
  if (kind === "note") return [stored, { label: "Read and indexed", state: read }];
  // Background analysis reports nothing until it finishes, so an unfinished one is only ever "not yet".
  const layout: StageState = status === "ready" && unitCounts(doc.processing_metadata) ? "done" : "next";
  return [stored, { label: "Text indexed", state: read }, { label: "Tables, captions and scans", state: layout }];
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;
