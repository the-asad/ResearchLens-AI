/**
 * Evidence contract for claim verification (Milestone 5C). Converts retrieval output into
 * `EvidenceUnit`s and REFUSES evidence whose provenance is incomplete: stance classification and the
 * verdict engine never see a passage they could not cite back to document, page and chunk.
 */
import type { Candidate, EvidencePassageOut, ScopedDocument } from "../rag/types";
import type { EvidenceModality, EvidenceUnit } from "./model";

export const MODALITY_BY_CONTENT_TYPE: Record<string, EvidenceModality> = {
  text: "prose", table: "table", figure: "figure_caption", graph: "figure_caption", equation: "equation",
  ocr_text: "ocr", handwritten_note: "note", image_note: "note",
};

export type ProvenanceProblem = { id: string; missing: string[] };

/** Required provenance; a unit lacking any of these is rejected, not "repaired". */
export function provenanceProblems(u: Partial<EvidenceUnit>): string[] {
  const missing: string[] = [];
  if (!u.chunkId) missing.push("chunkId");
  if (!u.documentId) missing.push("documentId");
  if (!u.documentTitle) missing.push("documentTitle");
  if (u.pageStart === null || u.pageStart === undefined) missing.push("page");
  if (!u.modality) missing.push("modality");
  if (!u.derivation) missing.push("derivation");
  if (!u.retrieval) missing.push("retrieval");
  if (typeof u.text !== "string" || !u.text.trim()) missing.push("text");
  // OCR and notes must carry their recognition confidence so low-quality text can be down-weighted.
  if ((u.modality === "ocr" || u.modality === "note") && (u.confidence === null || u.confidence === undefined)) missing.push("confidence");
  return missing;
}

/** Keep only units with complete provenance; report the rest (never silently pass them on). */
export function requireProvenance(units: Partial<EvidenceUnit>[]): { accepted: EvidenceUnit[]; rejected: ProvenanceProblem[] } {
  const accepted: EvidenceUnit[] = [];
  const rejected: ProvenanceProblem[] = [];
  for (const u of units) {
    const missing = provenanceProblems(u);
    if (missing.length) rejected.push({ id: u.id ?? u.chunkId ?? "?", missing });
    else accepted.push(u as EvidenceUnit);
  }
  return { accepted, rejected };
}

/** From a Research Chat evidence passage (already expanded with multimodal details). */
export function fromEvidencePassage(e: EvidencePassageOut, retrieval: EvidenceUnit["retrieval"], documentKind: EvidenceUnit["documentKind"] = "paper"): Partial<EvidenceUnit> {
  const modality = MODALITY_BY_CONTENT_TYPE[e.contentType ?? "text"] ?? "prose";
  return {
    id: `${e.chunkId}:${e.evidenceId}`,
    chunkId: e.chunkId,
    documentId: e.documentId,
    documentTitle: e.documentTitle,
    pageStart: e.pageStart,
    pageEnd: e.pageEnd,
    section: e.section,
    modality,
    text: e.content,
    ...(e.structured !== undefined && e.structured !== null ? { structured: e.structured } : {}),
    ...(e.bbox !== undefined && e.bbox !== null ? { bbox: e.bbox } : {}),
    hasAsset: e.hasAsset ?? false,
    derivation: e.derivation ?? "pdf_text",
    confidence: e.confidence ?? null,
    retrieval,
    sourceRole: "unknown", // primary/secondary is decided later (citation-pattern analysis), never assumed
    documentKind: modality === "note" ? "note" : documentKind,
  };
}

/** From a ranked retrieval candidate (+ optional multimodal details from the store). */
export function fromCandidate(
  c: Candidate,
  titles: Map<string, ScopedDocument>,
  method: EvidenceUnit["retrieval"]["method"],
  details?: { content_type: string; derivation: string; structured: unknown; bbox: unknown; has_asset: boolean; confidence: number | null },
): Partial<EvidenceUnit> {
  const modality = MODALITY_BY_CONTENT_TYPE[details?.content_type ?? "text"] ?? "prose";
  return {
    id: c.chunk_id,
    chunkId: c.chunk_id,
    documentId: c.document_id,
    documentTitle: titles.get(c.document_id)?.title,
    pageStart: c.page_start,
    pageEnd: c.page_end,
    section: c.section_title,
    modality,
    text: c.content,
    ...(details?.structured ? { structured: details.structured } : {}),
    ...(details?.bbox ? { bbox: details.bbox } : {}),
    hasAsset: details?.has_asset ?? false,
    derivation: details?.derivation ?? "pdf_text",
    confidence: details?.confidence ?? null,
    retrieval: { rank: c.fusedRank, score: c.dense?.similarity ?? c.lexical?.score ?? null, method },
    sourceRole: "unknown",
    documentKind: modality === "note" ? "note" : "paper",
  };
}
