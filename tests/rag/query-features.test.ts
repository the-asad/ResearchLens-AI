import { describe, expect, it } from "vitest";
import { analyzeQuery } from "@/lib/rag/query-features";

describe("analyzeQuery multi-paper intent", () => {
  it.each([
    "How many attention heads does the base Transformer use, and what is the dimension of each head?",
    "What does each layer of the encoder contain?",
    "Are both the encoder and decoder stacks six layers deep?",
    "What is the learning rate schedule?",
  ])("single-paper question is not multi-paper: %s", (q) => {
    expect(analyzeQuery(q).multiPaper).toBe(false);
  });

  it.each([
    "How do ALBERT and DistilBERT each make BERT smaller?",
    "Do both papers use next sentence prediction?",
    "What does each of the models use as its pre-training objective?",
    "Compare the pre-training objectives of ELECTRA and BERT.",
    "Which papers mask or corrupt about 15% of the input tokens?",
    "Does removing NSP hurt performance? Do the papers agree?",
  ])("cross-paper question is multi-paper: %s", (q) => {
    expect(analyzeQuery(q).multiPaper).toBe(true);
  });
});
