/**
 * Evidence matrix: Atomic claim × Paper × Evidence (Milestone 5C).
 *
 * Many passages from one paper are summarised into ONE paper-level position per atom, so a verbose
 * paper (or one that repeats a result in its abstract, body and conclusion) counts once. Within a paper,
 * support AND contradiction for the same atom is kept as `internallyConditional` (e.g. a result that
 * holds for small models but not large ones) instead of being cancelled out or majority-voted away.
 */
import type { EvidenceAssessment, Stance } from "./model";

export type PaperPosition = {
  atomId: string;
  documentId: string;
  documentTitle: string;
  /** All assessments from this paper for this atom (provenance kept). */
  assessments: EvidenceAssessment[];
  /** Raw counts — informational only; never used as votes. */
  counts: Record<Stance, number>;
  /** Strongest confidence per stance (0 if absent). */
  strongest: Record<Stance, number>;
  /** This paper both supports and contradicts the atom (typically under different conditions). */
  internallyConditional: boolean;
  /** Every non-neutral assessment from this paper is secondary (restating another paper). */
  secondaryOnly: boolean;
  /** Evidence comes only from the user's notes (never counted as published support). */
  notesOnly: boolean;
  /** Lowest OCR/extraction confidence among non-neutral evidence (null when parsed text). */
  minRecognitionConfidence: number | null;
  conditions: NonNullable<EvidenceAssessment["conditions"]>[];
};

export type EvidenceMatrix = { atomId: string; papers: PaperPosition[] }[];

const zero = (): Record<Stance, number> => ({ SUPPORTS: 0, CONTRADICTS: 0, QUALIFIES: 0, NEUTRAL: 0 });

export function buildEvidenceMatrix(atomIds: string[], assessments: EvidenceAssessment[]): EvidenceMatrix {
  return atomIds.map((atomId) => {
    const byDoc = new Map<string, EvidenceAssessment[]>();
    for (const a of assessments.filter((x) => x.atomId === atomId)) (byDoc.get(a.evidence.documentId) ?? byDoc.set(a.evidence.documentId, []).get(a.evidence.documentId)!).push(a);
    const papers = [...byDoc.entries()].map(([documentId, list]): PaperPosition => {
      const counts = zero();
      const strongest = zero();
      for (const a of list) {
        counts[a.stance]++;
        strongest[a.stance] = Math.max(strongest[a.stance], a.confidence);
      }
      const bearing = list.filter((a) => a.stance !== "NEUTRAL");
      const recog = bearing.map((a) => a.evidence.confidence).filter((c): c is number => typeof c === "number");
      return {
        atomId,
        documentId,
        documentTitle: list[0].evidence.documentTitle,
        assessments: list,
        counts,
        strongest,
        internallyConditional: counts.SUPPORTS > 0 && counts.CONTRADICTS > 0,
        secondaryOnly: bearing.length > 0 && bearing.every((a) => a.evidence.sourceRole === "secondary"),
        notesOnly: list.every((a) => a.evidence.documentKind === "note"),
        minRecognitionConfidence: recog.length ? Math.min(...recog) : null,
        conditions: bearing.map((a) => a.conditions).filter((c): c is NonNullable<typeof c> => !!c),
      };
    });
    return { atomId, papers };
  });
}

/**
 * The single, auditable position a paper takes on an atom (M5D, explicit cases):
 *   support + support            → SUPPORTS         (one vote, however many passages)
 *   contradict + contradict      → CONTRADICTS
 *   support + contradict         → MIXED_WITHIN_PAPER (never collapsed to either side; typically
 *                                  different experimental settings — see `conditions`)
 *   support + insufficient       → SUPPORTS         (neutral passages neither add nor dilute)
 *   qualified only               → QUALIFIES
 *   nothing credible             → NO_POSITION
 * Passages below `minConfidence` are ignored here but stay in `assessments` for audit.
 */
export type PaperPositionLabel = "SUPPORTS" | "CONTRADICTS" | "MIXED_WITHIN_PAPER" | "QUALIFIES" | "NO_POSITION";

export function paperPositionLabel(p: PaperPosition, minConfidence: number): PaperPositionLabel {
  const s = p.strongest.SUPPORTS >= minConfidence;
  const x = p.strongest.CONTRADICTS >= minConfidence;
  const q = p.strongest.QUALIFIES >= minConfidence;
  if (s && x) return "MIXED_WITHIN_PAPER";
  if (x) return "CONTRADICTS";
  if (s) return q ? "QUALIFIES" : "SUPPORTS";
  if (q) return "QUALIFIES";
  return "NO_POSITION";
}
