/** Local ONNX NLI scorer for the lab (approved models only; remote downloads disabled). */
import { env, AutoTokenizer, AutoModelForSequenceClassification, type PreTrainedTokenizer, type PreTrainedModel } from "@huggingface/transformers";
import type { NliScorer } from "../../../src/lib/claims/stance-classifiers";
env.allowRemoteModels = false;
env.cacheDir = "eval/cache/hf";

export async function localNli(modelId: string): Promise<{ score: NliScorer; rssDeltaMB: number; loadMs: number }> {
  const rss0 = process.memoryUsage().rss;
  const t0 = performance.now();
  const tok: PreTrainedTokenizer = await AutoTokenizer.from_pretrained(modelId);
  const model: PreTrainedModel = await AutoModelForSequenceClassification.from_pretrained(modelId, { dtype: "q8" });
  const id2label = (model.config as unknown as { id2label: Record<string, string> }).id2label;
  const idx = (name: string) => Number(Object.entries(id2label).find(([, l]) => l.toLowerCase().startsWith(name))![0]);
  const [E, C, N] = [idx("entail"), idx("contra"), idx("neutral")];
  const cache = new Map<string, ReturnType<NliScorer>>();
  const score: NliScorer = (premise, hypothesis) => {
    const k = `${premise}\u0000${hypothesis}`;
    if (!cache.has(k)) cache.set(k, (async () => {
      const inputs = tok(premise, { text_pair: hypothesis, truncation: true, max_length: 512 });
      const { logits } = await model(inputs);
      const z = (logits.tolist() as number[][])[0];
      const m = Math.max(...z);
      const ex = z.map((v) => Math.exp(v - m));
      const s = ex.reduce((a, b) => a + b, 0);
      return { entailment: ex[E] / s, contradiction: ex[C] / s, neutral: ex[N] / s };
    })());
    return cache.get(k)!;
  };
  return { score, rssDeltaMB: Math.round((process.memoryUsage().rss - rss0) / 1e6), loadMs: Math.round(performance.now() - t0) };
}
