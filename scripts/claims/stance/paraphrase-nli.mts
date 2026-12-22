/**
 * Phase 4 (M5D) — can bidirectional entailment make PARAPHRASED decompositions safe? (measurement only;
 * the production decomposition policy stays strict — ADR 0014).
 *
 * For every TRAIN/DEV gold decomposition:
 *   forward:  original claim ⊨ each atom            (no atom adds content)
 *   backward: conjunction of atoms ⊨ original claim (nothing was dropped)
 * Probes: the same claims with meaning-changing edits applied to an atom (negation flip, number change,
 * hedge removal, context removal) — a useful check must reject those.
 *
 * Requires a local NLI model (pending approval — NOT downloaded). Until then this script exits cleanly
 * with `blocked: no NLI model`, and the pure scoring function is unit-tested with a fake entailer.
 *   npx tsx scripts/claims/stance/paraphrase-nli.mts --model <local-onnx-repo-id>
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";

export type Entailer = (premise: string, hypothesis: string) => Promise<{ entailment: number; contradiction: number; neutral: number }>;

/** Meaning-changing edits used as negative probes (each must be REJECTED by a safe check). */
export const PROBES: { id: string; edit: (atom: string) => string | null }[] = [
  { id: "negate", edit: (a) => {
    const base: Record<string, string> = { has: "have", have: "have", uses: "use", use: "use", achieves: "achieve", achieve: "achieve", reaches: "reach", reach: "reach", improves: "improve", improve: "improve" };
    if (/\b(is|are|was|were)\b/.test(a)) return a.replace(/\b(is|are|was|were)\b/, "$1 not");
    const m = /\b(has|have|uses|use|achieves|achieve|reaches|reach|improves|improve)\b/.exec(a);
    return m ? a.replace(m[0], `does not ${base[m[0]]}`) : null;
  } },
  { id: "number", edit: (a) => (/\d/.test(a) ? a.replace(/(\d+(?:\.\d+)?)/, (m) => String(Number(m) * 2)) : null) },
  { id: "drop-hedge", edit: (a) => (/\b(may|might|about|approximately|roughly)\b/i.test(a) ? a.replace(/\b(may|might|about|approximately|roughly)\s+/i, "") : null) },
  { id: "drop-context", edit: (a) => (/\bon [A-Z][\w-]*/.test(a) ? a.replace(/\s+on [A-Z][\w -]*?(?=[.,]|$)/, "") : null) },
];

/** Pure scoring: forward/backward entailment for one decomposition at a provisional threshold. */
export async function scoreDecomposition(nli: Entailer, original: string, atoms: string[], threshold: number) {
  const forward = await Promise.all(atoms.map((a) => nli(original, a)));
  const backward = await nli(atoms.join(" "), original);
  return {
    forwardMin: Math.min(...forward.map((f) => f.entailment)),
    backward: backward.entailment,
    accepted: forward.every((f) => f.entailment >= threshold) && backward.entailment >= threshold,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { values } = parseArgs({ options: { model: { type: "string" } } });
  if (!values.model || !existsSync(`eval/cache/hf/${values.model}`)) {
    console.log(JSON.stringify({ blocked: "no approved local NLI model in eval/cache/hf — download requires approval (M5D report)" }));
    process.exit(0);
  }
  const { env, AutoTokenizer, AutoModelForSequenceClassification } = await import("@huggingface/transformers");
  env.allowRemoteModels = false;
  env.cacheDir = "eval/cache/hf";
  const tok = await AutoTokenizer.from_pretrained(values.model);
  const model = await AutoModelForSequenceClassification.from_pretrained(values.model, { dtype: "q8" });
  const id2label = (model.config as unknown as { id2label: Record<string, string> }).id2label;
  const nli: Entailer = async (premise, hypothesis) => {
    const inputs = tok(premise, { text_pair: hypothesis, truncation: true, max_length: 512 });
    const { logits } = await model(inputs);
    const z = (logits.tolist() as number[][])[0];
    const ex = z.map((v) => Math.exp(v - Math.max(...z)));
    const p = ex.map((v) => v / ex.reduce((s, x) => s + x, 0));
    const get = (name: string) => p[Number(Object.entries(id2label).find(([, l]) => l.toLowerCase().startsWith(name))![0])];
    return { entailment: get("entail"), contradiction: get("contra"), neutral: get("neutral") };
  };
  const { loadClaimcheck } = await import("../load.mjs");
  const claims = loadClaimcheck(["train", "dev"]).filter((c) => c.atoms.length > 1 || c.atoms[0].text !== c.claim);
  const rows = [];
  for (const c of claims) {
    const gold = await scoreDecomposition(nli, c.claim, c.atoms.map((a) => a.text), 0.5);
    const probes = [];
    for (const p of PROBES) {
      const edited = c.atoms.map((a, i) => (i === 0 ? p.edit(a.text) : a.text));
      if (edited[0] === null || edited[0] === c.atoms[0].text) continue;
      probes.push({ probe: p.id, ...(await scoreDecomposition(nli, c.claim, edited as string[], 0.5)) });
    }
    rows.push({ id: c.id, split: c.split, gold, probes });
  }
  mkdirSync("eval/results/m5", { recursive: true });
  writeFileSync(`eval/results/m5/paraphrase-nli-${values.model.replace(/\//g, "_")}-train+dev.json`, JSON.stringify({ threshold: "0.5 (PROVISIONAL)", rows }, null, 1) + "\n");
}
