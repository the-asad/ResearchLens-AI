/*
 * The worked examples on Research Chat and Verify Claim. Everything quoted is word for word from Attention Is
 * All You Need, on the page it is printed on. The outcomes were worked out by hand from the product's own
 * rules (tests/lessons.test.ts holds them to those rules). Nothing here is a live result.
 */
/** Named here on purpose: teaching material must not import the engine. The test keeps the names the same. */
export type Ending = "SUPPORTED" | "CONTRADICTED" | "PARTIALLY_SUPPORTED" | "MIXED_EVIDENCE" | "INSUFFICIENT_EVIDENCE" | "NOT_VERIFIABLE" | "UNAVAILABLE";

export const PAPER = "Attention Is All You Need";

export type Quote = { id: string; page: number; heading: string; type: "text" | "table" | "figure"; quote: string };
const q = (id: string, page: number, heading: string, quote: string, type: Quote["type"] = "text"): Quote => ({ id, page, heading, quote, type });

export const HEADS = q("E1", 5, "3.2.2 Multi-Head Attention", "In this work we employ h = 8 parallel attention layers, or heads.");
export const BASE_ROW = q("E2", 9, "Table 3, base row", "N = 6, d_model = 512, h = 8, BLEU 25.8", "table");
export const LAYERS = q("E3", 3, "3.1 Encoder and Decoder Stacks", "The encoder is composed of a stack of N = 6 identical layers.");
export const HARDWARE = q("E4", 7, "5.2 Hardware and Schedule", "We trained our models on one machine with 8 NVIDIA P100 GPUs.");
export const ADAM = q("E5", 7, "5.3 Optimizer", "We used the Adam optimizer");

/** Retrieved for the question about heads. Two are cited; the other two are about heads but give no number for the base model. */
export const INSPECT: (Quote & { cited: boolean; why: string })[] = [
  { ...HEADS, cited: true, why: "States the number directly, so the answer cites it." },
  { ...BASE_ROW, cited: true, why: "The base row gives the same number, so it is cited too." },
  { ...q("E3", 4, "Figure 2", "Multi-Head Attention consists of several attention layers running in parallel.", "figure"), cited: false, why: "On the subject, but “several” is not a number. It is kept and shown, not cited." },
  { ...q("E4", 9, "6.2 Model Variations", "While single-head attention is 0.9 BLEU worse than the best setting, quality also drops off with too many heads."), cited: false, why: "About other settings, not the base model. It is kept and shown, not cited." },
];

/** What a search for speech recognition comes closest to in this paper. */
export const NEAR: { quote: Quote; not: string }[] = [
  { quote: q("a", 10, "7 Conclusion", "We plan to extend the Transformer to problems involving input and output modalities other than text"), not: "A plan for later, not a result." },
  { quote: q("b", 1, "Abstract", "We show that the Transformer generalizes well to other tasks by applying it successfully to English constituency parsing"), not: "Another task, and it is written text." },
  { quote: q("c", 8, "Table 2", "The Transformer achieves better BLEU scores than previous state-of-the-art models on the English-to-German and English-to-French newstest2014 tests", "table"), not: "Translation, not speech." },
];

/** Four passages in one paper that all say the same thing. */
export const EIGHT_GPUS: Quote[] = [
  q("E1", 1, "Abstract", "after training for 3.5 days on eight GPUs"),
  q("E2", 2, "1 Introduction", "twelve hours on eight P100 GPUs"),
  q("E3", 7, "5.2 Hardware and Schedule", "We trained our models on one machine with 8 NVIDIA P100 GPUs."),
  q("E4", 8, "6.1 Machine Translation", "Training took 3.5 days on 8 P100 GPUs."),
];

export const CLAIMS = {
  supported: "The base Transformer model uses 8 attention heads.",
  contradicted: "The base Transformer model uses 16 attention heads.",
  silent: "The Transformer was evaluated on speech recognition.",
  compound: "The base Transformer uses 8 attention heads and was trained on 32 GPUs.",
  partial: "The base Transformer uses 8 attention heads and was evaluated on speech recognition.",
  opinion: "The Transformer is the most elegant architecture.",
  mixed: "Removing the extra layer improves accuracy.",
};

/** Some rows of Table 3, as printed. */
export const TABLE3 = { columns: ["", "N", "dmodel", "h", "dk", "BLEU"], rows: [["base", "6", "512", "8", "64", "25.8"], ["(A)", "", "", "1", "512", "24.9"], ["", "", "", "4", "128", "25.5"], ["", "", "", "16", "32", "25.8"], ["", "", "", "32", "16", "25.4"]] };

export type Row = { paper: string; part?: string; position: "SUPPORTS" | "CONTRADICTS" | "NO_POSITION"; refs: Quote[] };
const row = (position: Row["position"], refs: Quote[] = [], part?: string, paper = PAPER): Row => ({ paper, position, refs, part });

export const MATRIX: Row[] = [
  row("SUPPORTS", [HEADS, BASE_ROW], "It uses 8 attention heads"),
  row("SUPPORTS", [LAYERS], "It has 6 encoder layers"),
  row("CONTRADICTS", [HARDWARE], "It was trained on 32 GPUs"),
  row("NO_POSITION", [], "It was evaluated on speech recognition"),
];

export type State = { verdict: Ending; claim: string; made?: boolean; means: string; cause: string; rows: Row[]; none?: string; headline: string };
export const STATES: State[] = [
  { verdict: "SUPPORTED", claim: CLAIMS.supported, headline: "The paper states the same number of heads.", means: "The papers you chose say what the claim says.", cause: "At least one paper supports every part of the claim, and none contradicts it.", rows: [row("SUPPORTS", [HEADS, BASE_ROW])] },
  { verdict: "CONTRADICTED", claim: CLAIMS.contradicted, headline: "The paper gives another number: 8.", means: "The papers say something that cannot be true if the claim is.", cause: "At least one paper contradicts it, and none supports it. One contradicted part is enough for the whole claim.", rows: [row("CONTRADICTS", [HEADS, BASE_ROW])] },
  { verdict: "PARTIALLY_SUPPORTED", claim: CLAIMS.partial, headline: "One part is supported. The other is not established.", means: "Some of the claim holds, or it holds only under a narrower condition.", cause: "One part is supported and another is not, or a paper supports it only for certain settings.", rows: [row("SUPPORTS", [HEADS, BASE_ROW], "It uses 8 attention heads"), row("NO_POSITION", [], "It was evaluated on speech recognition")] },
  { verdict: "MIXED_EVIDENCE", claim: CLAIMS.mixed, made: true, headline: "One paper supports it and another contradicts it.", means: "Your papers disagree with each other.", cause: "At least one paper supports the claim and a different paper contradicts it. They are not averaged.", rows: [row("SUPPORTS", [], undefined, "Paper A"), row("CONTRADICTS", [], undefined, "Paper B")] },
  { verdict: "INSUFFICIENT_EVIDENCE", claim: CLAIMS.silent, headline: "No passage settles it either way.", means: "The papers neither establish the claim nor rule it out. It may still be true.", cause: "Passages were found and read, but none of them decides it.", rows: [row("NO_POSITION")] },
  { verdict: "NOT_VERIFIABLE", claim: CLAIMS.opinion, headline: "This is an opinion, so there is nothing to look up.", means: "It is an opinion or a recommendation. No paper can prove it.", cause: "The wording is recognised before any search. Rewrite it as a fact and it can be checked.", rows: [], none: "No search was made, so there is no matrix." },
  { verdict: "UNAVAILABLE", claim: CLAIMS.supported, headline: "The evidence could not be read just now.", means: "Something failed on our side. It says nothing about your claim.", cause: "The service that reads the passages did not answer, so no verdict is given. Try again shortly.", rows: [], none: "The evidence was not fully read, so there is no matrix." },
];
