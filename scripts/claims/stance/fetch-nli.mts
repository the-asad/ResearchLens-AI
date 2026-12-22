/**
 * Download the local NLI model APPROVED on 2026-12-07 (M5D) into eval/cache/hf (git-ignored), quantized
 * ONNX only. Nothing else is fetched; evaluation scripts run with remote downloads disabled.
 * Approval was narrowed to the MIT-licensed large model only. Xenova/nli-deberta-v3-base had already been
 * fetched under the earlier two-model approval; it is NOT evaluated and is not re-fetched by this script.
 *   npx tsx scripts/claims/stance/fetch-nli.mts
 */
import { env, AutoTokenizer, AutoModelForSequenceClassification } from "@huggingface/transformers";
env.cacheDir = "eval/cache/hf";
env.allowRemoteModels = true;
export const APPROVED_NLI_MODELS = [
  { id: "MoritzLaurer/DeBERTa-v3-large-mnli-fever-anli-ling-wanli", note: "MIT; MNLI+FEVER+ANLI+LingNLI+WANLI; quantized ≈643 MB" },
] as const;
if (import.meta.url === `file://${process.argv[1]}`) {
  for (const m of APPROVED_NLI_MODELS) {
    const t0 = Date.now();
    await AutoTokenizer.from_pretrained(m.id);
    const model = await AutoModelForSequenceClassification.from_pretrained(m.id, { dtype: "q8" });
    console.log(JSON.stringify({ model: m.id, id2label: (model.config as unknown as { id2label: Record<string, string> }).id2label, seconds: Math.round((Date.now() - t0) / 1000) }));
  }
}
