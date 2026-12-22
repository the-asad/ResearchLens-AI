/**
 * Adapter from the provider gateway to the stance classifier's `StructuredCompletion` contract
 * (Milestone 5E). No `server-only`, no environment: unit-tested with fake providers.
 */
import { z } from "zod";
import type { GenerationMetadata } from "@/lib/ai/types";
import type { StructuredCompletion } from "@/lib/claims/stance-classifiers";

/** Loose shape check only — the stance contract (labels, quotes, provenance) is enforced downstream. */
export const STANCE_PARSER = z.object({
  results: z.array(z.object({ id: z.string(), stance: z.string(), confidence: z.number(), quote: z.string() })),
});
export type StanceJson = z.infer<typeof STANCE_PARSER>;

/** The provider the stance configuration was MEASURED on (ADR 0015); anything else is a fallback. */
export const MEASURED_STANCE_PROVIDER = "groq";

export type StructuredGenerate = (req: { task: string; input: string; schemaName: string; jsonSchema: Record<string, unknown>; parser: typeof STANCE_PARSER; prefer: "groq"; temperature: number; maxOutputTokens: number }) => Promise<{ data: StanceJson; metadata: GenerationMetadata }>;

export function stanceCompletion(generate: StructuredGenerate, now: () => number = () => performance.now()): StructuredCompletion {
  return async ({ task, input, schemaName, schema }) => {
    const t0 = now();
    const { data, metadata } = await generate({ task, input, schemaName, jsonSchema: schema, parser: STANCE_PARSER, prefer: MEASURED_STANCE_PROVIDER, temperature: 0, maxOutputTokens: 1600 });
    return {
      json: data,
      meta: {
        provider: metadata.provider, model: metadata.model, latencyMs: metadata.latencyMs ?? now() - t0,
        inputTokens: metadata.usage?.inputTokens, outputTokens: metadata.usage?.outputTokens,
        fallbackUsed: metadata.provider !== MEASURED_STANCE_PROVIDER,
      },
    };
  };
}
