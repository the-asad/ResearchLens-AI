/**
 * M5B reproduction (audit 2026-12-06): routeGeneration never recorded successful calls, so a model's
 * consecutive-failure count never reset. Scattered, non-consecutive transient failures therefore
 * eventually put a healthy model into cooldown and skipped it.
 */
import { describe, expect, it } from "vitest";
import { routeGeneration, type ProviderTarget } from "@/lib/ai/router";
import { createHealthRegistry } from "@/lib/ai/health";
import { AiProviderError } from "@/lib/ai/errors";

const base = { system: "s", input: "i", temperature: 0, maxOutputTokens: 10 };

describe("provider health: success resets failure state (bug reproduction)", () => {
  it("non-consecutive transient failures separated by successes never trip the cooldown", async () => {
    const health = createHealthRegistry(() => 0);
    const script = ["fail", "ok", "fail", "ok", "fail", "ok", "fail"]; // never two failures in a row
    let i = 0;
    const primary: ProviderTarget = {
      provider: "gemini", model: "p", retries: 0,
      call: async () => {
        // A generic transient (HTTP 500), so only the success-reset behaviour is exercised.
        if (script[i++] === "fail") throw new AiProviderError("500", "transient", "gemini", 500);
        return { text: "ok", model: "p" };
      },
    };
    const fallback: ProviderTarget = { provider: "groq", model: "g", retries: 0, call: async () => ({ text: "ok", model: "g" }) };
    for (let r = 0; r < script.length; r++) await routeGeneration([primary, fallback], base, { health, sleep: async () => {} });
    const p = health.snapshot().find((s) => s.key === "gemini:p")!;
    expect(p.ok).toBe(3);
    expect(p.consecutiveFailures).toBe(1);
    expect(health.isAvailable("gemini", "p")).toBe(true);
  });
});
