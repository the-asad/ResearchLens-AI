/*
 * Twelve pieces of evidence for the illustrated question. Ten are quoted from Vaswani et al. (2017),
 * "Attention Is All You Need", and were checked against the paper; two stand for a reader's own material.
 */
export type EvidenceCard = { id: string; text: string; page: string; section: string; type: "Text" | "Table" | "Caption" | "Scan" | "Note"; hit?: "E1" | "E2" };

export const CARDS: EvidenceCard[] = [
  { id: "c1", text: "28.4 BLEU on the WMT 2014 English-to-German translation task", page: "1", section: "Abstract", type: "Text" },
  { id: "c2", text: "composed of a stack of N = 6 identical layers", page: "3", section: "3.1", type: "Text" },
  { id: "c3", text: "Figure 2: Multi-Head Attention", page: "4", section: "3.2", type: "Caption" },
  { id: "c4", text: "we employ h = 8 parallel attention layers, or heads", page: "5", section: "3.2.2", type: "Text", hit: "E1" },
  { id: "c5", text: "the inner-layer has dimensionality 2048", page: "5", section: "3.3", type: "Text" },
  { id: "c6", text: "sine and cosine functions of different frequencies", page: "6", section: "3.5", type: "Text" },
  { id: "c7", text: "one machine with 8 NVIDIA P100 GPUs", page: "7", section: "5.2", type: "Text" },
  { id: "c8", text: "We used warmup_steps = 4000", page: "7", section: "5.3", type: "Text" },
  { id: "c9", text: "Table 3, base row", page: "9", section: "Table 3", type: "Table", hit: "E2" },
  { id: "c10", text: "such as images, audio and video", page: "10", section: "7", type: "Text" },
  { id: "c11", text: "", page: "2", section: "", type: "Scan" },
  { id: "c12", text: "compare with Table 3", page: "", section: "", type: "Note" },
];
