import "server-only";
import { createClient } from "@/lib/supabase/server";
import { generateStructuredRaw } from "@/lib/ai";
import { embedderFor } from "@/lib/rag/server";
import { supabaseRetrievalStore } from "@/lib/rag/store-supabase";
import { ruleBasedDecomposer } from "@/lib/claims/decomposition";
import { createStagesRetriever, verifyClaim } from "@/lib/claims/verify";
import { llmClassifier, rulesClassifier } from "@/lib/claims/stance-classifiers";
import { stanceCompletion } from "./stance-completion";
import { STATED_PRECISION } from "@/lib/claims/numeric";
import { buildView, normativePrecheck, notVerifiableView, numericCrossCheck, type VerifyClaimView } from "@/lib/claims/product";

/**
 * Verify Claim — server wiring (Milestone 5E). Reuses the Research Chat building blocks: the
 * RLS-scoped retrieval store, the owner-scoped embedding cache and the provider gateway.
 *
 * Decisions (ADR 0015, provisional until the second annotation — M5F):
 *  - stance: batched structured LLM, Groq first (the configuration measured in M5D), Gemini fallback;
 *  - claim reranker: OFF (the measured cross-encoder is 14–28 s/query on CPU);
 *  - decomposition: deterministic rule-based decomposer with meaning safeguards;
 *  - verdict thresholds: PROVISIONAL_VERDICT_CONFIG (untuned); numeric tolerance policy undecided, so
 *    the numeric rules run as an audit cross-check only.
 */
const groqFirstCompletion = stanceCompletion((req) => generateStructuredRaw(req));

export const STANCE_TOP_K = 8; // passages per atom — one batched stance call per atom (provisional)

export async function verifyClaimForUser(userId: string, input: { claim: string; projectId: string; documentIds: string[] | null }): Promise<VerifyClaimView> {
  const cue = normativePrecheck(input.claim);
  if (cue) return notVerifiableView(input.claim, cue);

  const supabase = await createClient();
  const store = supabaseRetrievalStore(supabase); // RLS: only the caller's own projects / documents
  const embedder = embedderFor(userId); // owner-scoped cache: never shared across users
  const result = await verifyClaim(
    {
      decomposer: ruleBasedDecomposer,
      retrieve: createStagesRetriever({ store, embedder }, { topK: STANCE_TOP_K }),
      stance: llmClassifier(groqFirstCompletion, { batchSize: STANCE_TOP_K, id: "llm-groq-first" }),
      tolerancePolicy: "undecided (numeric rules are an audit cross-check only)",
    },
    { id: crypto.randomUUID(), text: input.claim, projectId: input.projectId, documentIds: input.documentIds },
  );
  const atoms = result.decomposition.status === "ok" ? result.decomposition.atoms : result.decomposition.status === "unsafe" ? [result.decomposition.fallback] : [];
  const checks = result.assessments?.length ? await numericCrossCheck(atoms, result.assessments, rulesClassifier({ policy: STATED_PRECISION, minAnchorCoverage: 0.5 })) : [];
  return buildView(result, checks);
}
