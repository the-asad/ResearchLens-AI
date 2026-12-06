/**
 * Deterministic document representation for document-level retrieval (no LLM summary):
 *   "Paper: <title>\n\nAbstract: <abstract>"
 * Measured on the 13-paper benchmark with gemini-embedding-2 (ADR 0011): document R@1 0.974,
 * R@3 1.0 — headings added nothing; title alone 0.868.
 */
import type { Block } from "./pdf/types";

export const DOC_REP_VERSION = "docrep-title-abstract-v1";

export function extractAbstract(blocks: Block[], maxChars = 2000) {
  const i = blocks.findIndex((b) => b.kind === "heading" && /^abstract$/i.test(b.text.replace(/[.:]$/, "")));
  const paras: string[] = [];
  if (i >= 0) {
    for (let j = i + 1; j < blocks.length && blocks[j].kind !== "heading" && paras.join(" ").length < maxChars; j++) paras.push(blocks[j].text);
  } else {
    // No "Abstract" heading: fall back to the first two paragraphs of page 1.
    paras.push(...blocks.filter((b) => b.kind === "paragraph" && b.page === 1).slice(0, 2).map((b) => b.text));
  }
  return paras.join(" ").slice(0, maxChars);
}

export function documentRepresentation(title: string | null, blocks: Block[]) {
  return `Paper: ${title ?? "Untitled"}\n\nAbstract: ${extractAbstract(blocks)}`;
}
