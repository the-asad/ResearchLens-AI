/**
 * Milestone 5B — provider reliability and latency scenarios, fully deterministic: fake providers,
 * fake timers and an injected clock. No network, no API quota.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_DEADLINE_MS, flightKey, resetQuotaState, routeGeneration, type ProviderTarget, type RouterOptions } from "@/lib/ai/router";
import { createHealthRegistry, OVERLOAD_COOLDOWN_MS, PROBE_LEASE_MS } from "@/lib/ai/health";
import { AiProviderError, AiUnavailableError } from "@/lib/ai/errors";
import type { ProviderCall } from "@/lib/ai/types";

const base = { system: "s", input: "i", temperature: 0, maxOutputTokens: 10 };

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(0);
  resetQuotaState();
});
afterEach(() => vi.useRealTimers());

/** A fake model: answers after `latencyMs`, or fails / hangs. Honours the abort signal unless told not to. */
function fake(model: string, behaviour: { latencyMs?: number; fail?: () => AiProviderError; hang?: boolean; ignoreAbort?: boolean }, provider: "gemini" | "groq" = "gemini") {
  const call = vi.fn(
    (c: ProviderCall) =>
      new Promise<{ text: string; model: string }>((resolve, reject) => {
        if (!behaviour.ignoreAbort) c.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
        if (behaviour.hang) return;
        setTimeout(() => (behaviour.fail ? reject(behaviour.fail()) : resolve({ text: "ok", model })), behaviour.latencyMs ?? 1500);
      }),
  );
  // Mirrors production (AI_LIMITS): Gemini 30 s, Groq 15 s per attempt; 45 s stage deadline (router default).
  return { provider, model, retries: 1, timeoutMs: provider === "gemini" ? 30_000 : 15_000, call } satisfies ProviderTarget & { call: typeof call };
}
const http = (status: number, provider: "gemini" | "groq" = "gemini", retryAfterMs?: number, kind: "transient" | "quota" = "transient") =>
  () => new AiProviderError(`HTTP ${status}`, kind, provider, status, retryAfterMs);

/** Run a route under fake timers and report virtual elapsed time. */
async function run(targets: ProviderTarget[], opts: RouterOptions = {}) {
  const health = opts.health ?? createHealthRegistry(() => Date.now());
  const t0 = Date.now();
  const p = routeGeneration(targets, base, { now: () => Date.now(), health, ...opts });
  const settled = p.then((r) => ({ ok: true as const, r }), (e: unknown) => ({ ok: false as const, e }));
  await vi.runAllTimersAsync();
  const out = await settled;
  return { ...out, elapsed: Date.now() - t0, health };
}

describe("latency scenarios (virtual time)", () => {
  it("healthy Gemini: one call, normal latency, no fallback", async () => {
    const g = fake("gemini-p", { latencyMs: 1500 });
    const groq = fake("groq", { latencyMs: 400 }, "groq");
    const res = await run([g, groq]);
    expect(res.ok && res.r.metadata.fallbackUsed).toBe(false);
    expect(res.elapsed).toBe(1500);
    expect(groq.call).not.toHaveBeenCalled();
  });

  it("Gemini 503 high demand: no retry on that model, immediate fallback, later requests skip it", async () => {
    const g = fake("gemini-p", { latencyMs: 300, fail: http(503) });
    const gf = fake("gemini-f", { latencyMs: 300, fail: http(503) });
    const groq = fake("groq", { latencyMs: 400 }, "groq");
    const first = await run([g, gf, groq]);
    expect(first.ok && first.r.metadata.model).toBe("groq");
    expect(g.call).toHaveBeenCalledTimes(1);
    expect(gf.call).toHaveBeenCalledTimes(1);
    expect(first.elapsed).toBe(1000); // was minutes of retries + 60 s timeouts before M5B
    const second = await run([g, gf, groq], { health: first.health });
    expect(g.call).toHaveBeenCalledTimes(1); // circuit open → skipped, no request spent
    expect(second.elapsed).toBe(400);
    expect(second.ok && second.r.metadata.attempts.filter((a) => a.status === "skipped")).toHaveLength(2);
  });

  it("Gemini timeout: one bounded timeout (30 s), then fallback; a single timeout does not sideline the model", async () => {
    const g = fake("gemini-p", { hang: true });
    const groq = fake("groq", { latencyMs: 400 }, "groq");
    const res = await run([g, groq]);
    expect(res.ok && res.r.metadata.model).toBe("groq");
    expect(g.call).toHaveBeenCalledTimes(1);
    expect(res.elapsed).toBe(30_400);
    expect(res.health.isAvailable("gemini", "gemini-p")).toBe(true);
    // A second consecutive timeout opens the circuit; the third request skips Gemini at no cost.
    await run([g, groq], { health: res.health });
    expect(res.health.isAvailable("gemini", "gemini-p")).toBe(false);
    const third = await run([g, groq], { health: res.health });
    expect(g.call).toHaveBeenCalledTimes(2);
    expect(third.elapsed).toBe(400);
  });

  it("a healthy-but-slow Gemini answer (22 s, as observed under load) is NOT abandoned", async () => {
    const g = fake("gemini-p", { latencyMs: 22_000 });
    const groq = fake("groq", { latencyMs: 400 }, "groq");
    const res = await run([g, groq]);
    expect(res.ok && res.r.metadata.model).toBe("gemini-p");
    expect(groq.call).not.toHaveBeenCalled();
    expect(res.elapsed).toBe(22_000);
  });

  it("rejected output (invalid_request) never counts toward opening the circuit", async () => {
    const health = createHealthRegistry(() => Date.now());
    for (let i = 0; i < 5; i++) health.recordFailure("gemini", "p", "invalid_request", 10);
    health.recordFailure("gemini", "p", "transient", 10, undefined, "server_error");
    expect(health.isAvailable("gemini", "p")).toBe(true);
    expect(health.snapshot()[0].consecutiveFailures).toBe(1);
  });

  it("both Gemini models hanging: budget is reserved so a healthy Groq is still reached within the deadline", async () => {
    // Regression found while measuring M5B: without a reserve, the second Gemini model consumed the
    // remaining budget and Groq was never tried.
    const groq = fake("groq", { latencyMs: 400 }, "groq");
    const res = await run([fake("gemini-p", { hang: true }), fake("gemini-f", { hang: true }), groq]);
    expect(res.ok && res.r.metadata.model).toBe("groq");
    expect(res.elapsed).toBe(30_000 + 10_000 + 400);
    expect(res.elapsed).toBeLessThanOrEqual(DEFAULT_DEADLINE_MS);
    // The fallback Gemini attempt was cut by the budget reserve, not its own timeout: not penalised.
    expect(res.health.isAvailable("gemini", "gemini-f")).toBe(true);
  });

  it("a provider that ignores the abort signal still cannot hold the stage past its timeout", async () => {
    const g = fake("gemini-p", { hang: true, ignoreAbort: true });
    const groq = fake("groq", { latencyMs: 400 }, "groq");
    const res = await run([g, groq]);
    expect(res.ok).toBe(true);
    expect(res.elapsed).toBe(30_400);
  });

  it("quota exhausted: immediate skip (0 ms, no request) until the reset hint", async () => {
    const health = createHealthRegistry(() => Date.now());
    health.recordFailure("gemini", "gemini-p", "quota", 1, 3_600_000);
    const g = fake("gemini-p", { latencyMs: 1000 });
    const groq = fake("groq", { latencyMs: 400 }, "groq");
    const res = await run([g, groq], { health });
    expect(g.call).not.toHaveBeenCalled();
    expect(res.elapsed).toBe(400);
  });

  it("a daily-quota 429 opens the circuit and falls back without retrying", async () => {
    const g = fake("gemini-p", { latencyMs: 200, fail: http(429, "gemini", 20 * 3600_000, "quota") });
    const groq = fake("groq", { latencyMs: 400 }, "groq");
    const res = await run([g, groq]);
    expect(g.call).toHaveBeenCalledTimes(1);
    expect(res.ok && res.r.metadata.model).toBe("groq");
    expect(res.health.snapshot().find((s) => s.model === "gemini-p")).toMatchObject({ state: "open", reason: "quota" });
  });

  it("Retry-After: a short hint (2 s) is honoured on the same model; a long hint (60 s) falls back immediately", async () => {
    let n = 0;
    const flaky: ProviderTarget = {
      provider: "groq", model: "groq", retries: 1, timeoutMs: 15_000,
      call: vi.fn(async () => {
        if (n++ === 0) throw new AiProviderError("429", "transient", "groq", 429, 2_000);
        return { text: "ok", model: "groq" };
      }),
    };
    const short = await run([flaky]);
    expect(short.ok).toBe(true);
    expect(flaky.call).toHaveBeenCalledTimes(2);
    expect(short.elapsed).toBe(2_000);

    const g = fake("gemini-p", { latencyMs: 100, fail: http(429, "gemini", 60_000) });
    const groq = fake("groq", { latencyMs: 400 }, "groq");
    const long = await run([g, groq]);
    expect(g.call).toHaveBeenCalledTimes(1);
    expect(long.elapsed).toBe(500);
  });

  it("Groq failure while Gemini is healthy has no effect", async () => {
    const g = fake("gemini-p", { latencyMs: 1500 });
    const groq = fake("groq", { fail: http(500, "groq") }, "groq");
    const res = await run([g, groq]);
    expect(res.ok && res.r.metadata.model).toBe("gemini-p");
    expect(groq.call).not.toHaveBeenCalled();
  });

  it("all providers unavailable (hanging): clean AiUnavailableError within the 45 s stage deadline", async () => {
    const res = await run([fake("gemini-p", { hang: true }), fake("gemini-f", { hang: true }), fake("groq", { hang: true }, "groq")]);
    expect(res.ok).toBe(false);
    expect(!res.ok && res.e).toBeInstanceOf(AiUnavailableError);
    expect(res.elapsed).toBeLessThanOrEqual(DEFAULT_DEADLINE_MS);
  });

  it("all providers failing fast: clean failure in well under a second", async () => {
    const res = await run([fake("gemini-p", { latencyMs: 200, fail: http(503) }), fake("gemini-f", { latencyMs: 200, fail: http(503) }), fake("groq", { latencyMs: 200, fail: http(503, "groq") }, "groq")]);
    expect(res.ok).toBe(false);
    expect(res.elapsed).toBe(600);
  });

  it("an attempt cut short only by the stage deadline does not open the model's circuit", async () => {
    const res = await run([fake("gemini-p", { hang: true })], { deadlineMs: 5_000 });
    expect(res.ok).toBe(false);
    expect(res.elapsed).toBe(5_000);
    expect(res.health.isAvailable("gemini", "gemini-p")).toBe(true);
  });

  it("generic transients (HTTP 500) retry once with backoff, then fall back; the circuit opens after 2 in a row", async () => {
    const g = fake("gemini-p", { latencyMs: 100, fail: http(500) });
    const groq = fake("groq", { latencyMs: 400 }, "groq");
    const res = await run([g, groq], { baseDelayMs: 600 });
    expect(g.call).toHaveBeenCalledTimes(2);
    expect(res.elapsed).toBe(100 + 600 + 100 + 400);
    expect(res.health.snapshot().find((s) => s.model === "gemini-p")).toMatchObject({ state: "open", reason: "cooldown" });
  });

  it("no parallel hedging: the fallback is not called while the primary is still in flight", async () => {
    const g = fake("gemini-p", { latencyMs: 10_000 });
    const groq = fake("groq", { latencyMs: 400 }, "groq");
    const health = createHealthRegistry(() => Date.now());
    const p = routeGeneration([g, groq], base, { now: () => Date.now(), health });
    await vi.advanceTimersByTimeAsync(9_000);
    expect(groq.call).not.toHaveBeenCalled();
    await vi.runAllTimersAsync();
    expect((await p).metadata.model).toBe("gemini-p");
  });
});

describe("circuit breaker: half-open recovery", () => {
  it("after the cooldown exactly one probe is admitted; concurrent requests keep skipping", () => {
    const h = createHealthRegistry(() => Date.now());
    h.recordFailure("gemini", "p", "transient", 10, undefined, "overload");
    expect(h.tryAcquire("gemini", "p")).toBe(false);
    vi.setSystemTime(OVERLOAD_COOLDOWN_MS + 1);
    expect(h.tryAcquire("gemini", "p")).toBe(true); // the probe
    expect(h.tryAcquire("gemini", "p")).toBe(false); // concurrent request: skip
    expect(h.snapshot()[0].state).toBe("half-open");
  });

  it("probe success closes the circuit and resets failure state", () => {
    const h = createHealthRegistry(() => Date.now());
    h.recordFailure("gemini", "p", "transient", 10, undefined, "overload");
    vi.setSystemTime(OVERLOAD_COOLDOWN_MS + 1);
    h.tryAcquire("gemini", "p");
    h.recordSuccess("gemini", "p", 900);
    expect(h.snapshot()[0]).toMatchObject({ state: "closed", consecutiveFailures: 0, reopenCount: 0 });
    expect(h.tryAcquire("gemini", "p")).toBe(true);
  });

  it("probe failure re-opens the circuit with a doubled cooldown", () => {
    const h = createHealthRegistry(() => Date.now());
    h.recordFailure("gemini", "p", "transient", 10, undefined, "overload");
    vi.setSystemTime(OVERLOAD_COOLDOWN_MS + 1);
    h.tryAcquire("gemini", "p");
    h.recordFailure("gemini", "p", "transient", 10, undefined, "overload");
    const s = h.snapshot()[0];
    expect(s).toMatchObject({ state: "open", reopenCount: 1 });
    expect(s.unavailableUntil).toBe(OVERLOAD_COOLDOWN_MS + 1 + 2 * OVERLOAD_COOLDOWN_MS);
  });

  it("a probe that never reports back frees its lease", () => {
    const h = createHealthRegistry(() => Date.now());
    h.recordFailure("gemini", "p", "transient", 10, undefined, "overload");
    vi.setSystemTime(OVERLOAD_COOLDOWN_MS + 1);
    expect(h.tryAcquire("gemini", "p")).toBe(true);
    vi.setSystemTime(OVERLOAD_COOLDOWN_MS + 1 + PROBE_LEASE_MS + 1);
    expect(h.tryAcquire("gemini", "p")).toBe(true);
  });

  it("the router recovers a model through a half-open probe", async () => {
    const health = createHealthRegistry(() => Date.now());
    health.recordFailure("gemini", "gemini-p", "transient", 10, undefined, "overload");
    vi.setSystemTime(OVERLOAD_COOLDOWN_MS + 1);
    const g = fake("gemini-p", { latencyMs: 800 });
    const res = await run([g, fake("groq", { latencyMs: 400 }, "groq")], { health });
    expect(res.ok && res.r.metadata.model).toBe("gemini-p");
    expect(health.snapshot()[0].state).toBe("closed");
  });
});

describe("single-flight", () => {
  it("identical concurrent requests share one provider call", async () => {
    const g = fake("gemini-p", { latencyMs: 1000 });
    const health = createHealthRegistry(() => Date.now());
    const opts = { now: () => Date.now(), health, singleFlightKey: "same" };
    const a = routeGeneration([g], base, opts);
    const b = routeGeneration([g], base, opts);
    await vi.runAllTimersAsync();
    const [ra, rb] = await Promise.all([a, b]);
    expect(g.call).toHaveBeenCalledTimes(1);
    expect(ra.output.text).toBe("ok");
    expect(rb.metadata.singleFlight).toBe("joined");
  });

  it("different keys, or sequential identical requests, are not merged", async () => {
    const g = fake("gemini-p", { latencyMs: 1000 });
    const health = createHealthRegistry(() => Date.now());
    const a = routeGeneration([g], base, { now: () => Date.now(), health, singleFlightKey: "k1" });
    const b = routeGeneration([g], base, { now: () => Date.now(), health, singleFlightKey: "k2" });
    await vi.runAllTimersAsync();
    await Promise.all([a, b]);
    const c = routeGeneration([g], base, { now: () => Date.now(), health, singleFlightKey: "k1" });
    await vi.runAllTimersAsync();
    await c;
    expect(g.call).toHaveBeenCalledTimes(3);
  });

  it("a shared failure is delivered to every joined caller and the key is released", async () => {
    const g = fake("gemini-p", { latencyMs: 100, fail: http(503) });
    const health = createHealthRegistry(() => Date.now());
    const opts = { now: () => Date.now(), health, singleFlightKey: "f" };
    const a = routeGeneration([g], base, opts).catch((e) => e);
    const b = routeGeneration([g], base, opts).catch((e) => e);
    await vi.runAllTimersAsync();
    expect(await a).toBeInstanceOf(AiUnavailableError);
    expect(await b).toBeInstanceOf(AiUnavailableError);
    expect(g.call).toHaveBeenCalledTimes(1);
  });
});

describe("single-flight key", () => {
  const base = { kind: "json", schemaName: "grades", schema: { type: "object" }, system: "s", input: "i", temperature: 0, maxOutputTokens: 1200 };
  it("differs whenever anything that shapes the output differs", () => {
    const k = flightKey(["a", "b"], base);
    expect(flightKey(["a", "b"], { ...base })).toBe(k);
    for (const variant of [{ temperature: 0.2 }, { maxOutputTokens: 1500 }, { schema: { type: "array" } }, { schemaName: "other" }, { input: "j" }, { system: "t" }])
      expect(flightKey(["a", "b"], { ...base, ...variant })).not.toBe(k);
    expect(flightKey(["a"], base)).not.toBe(k);
  });
});
