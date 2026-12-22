/**
 * Pure helpers for structured generation routing (Milestone 5E). Kept free of `server-only` and
 * environment access so the fallback behaviour is unit-testable with fake providers.
 */
import type { z } from "zod";
import { AiProviderError } from "./errors";
import { routeGeneration, type ProviderTarget, type RouterOptions } from "./router";
import type { GenerationMetadata } from "./types";

/** Preferred provider first (keeping the catalog's order within each group); the rest stay as fallbacks. */
export function preferProvider(targets: ProviderTarget[], prefer?: ProviderTarget["provider"]): ProviderTarget[] {
  if (!prefer) return targets;
  return [...targets.filter((t) => t.provider === prefer), ...targets.filter((t) => t.provider !== prefer)];
}

export function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/**
 * Validate structured output INSIDE the provider call, so a malformed reply is a failed attempt and
 * the router moves on to the next target (it never reaches the caller).
 */
export function validatingTarget<T>(target: ProviderTarget, parser: z.ZodType<T>): ProviderTarget {
  return {
    ...target,
    call: async (c) => {
      const out = await target.call(c);
      if (!parser.safeParse(safeJson(out.text)).success) throw new AiProviderError("Structured output failed validation", "invalid_request", target.provider);
      return out;
    },
  };
}

/**
 * Route one structured request across `targets` (preferred provider first, validation inside each
 * call). The environment-free core of `generateStructuredRaw`; tests drive it with fake providers.
 */
export async function routeStructured<T>(
  targets: ProviderTarget[],
  req: { system: string; input: string; jsonSchema: Record<string, unknown>; schemaName: string; parser: z.ZodType<T>; prefer?: ProviderTarget["provider"]; temperature?: number; maxOutputTokens?: number },
  opts: RouterOptions = {},
): Promise<{ data: T; metadata: GenerationMetadata }> {
  const chain = preferProvider(targets, req.prefer).map((t) => validatingTarget(t, req.parser));
  const { output, metadata } = await routeGeneration(
    chain,
    { system: req.system, input: req.input, temperature: req.temperature ?? 0, maxOutputTokens: req.maxOutputTokens ?? 2048, json: { schema: req.jsonSchema, name: req.schemaName } },
    opts,
  );
  return { data: req.parser.parse(safeJson(output.text)), metadata };
}
