import { createHash } from "node:crypto";
import { AiProviderError, AiUnavailableError } from "./errors";
import { providerHealth, type FailureSignal, type HealthRegistry } from "./health";
import type {
  GenerationMetadata,
  ProviderAttempt,
  ProviderCall,
  ProviderName,
  ProviderOutput,
} from "./types";

export type ProviderTarget = {
  provider: ProviderName;
  model: string;
  call: (input: ProviderCall) => Promise<ProviderOutput>;
  /** Extra attempts on retryable transient errors (rate limit / 5xx other than 503/504 / network). */
  retries: number;
  /** Per-model attempt timeout; defaults to RouterOptions.timeoutMs. */
  timeoutMs?: number;
};

export type RouterOptions = {
  /** Default per-attempt timeout (ms) when a target has none. */
  timeoutMs?: number;
  /** Overall budget for this stage across ALL targets and retries (ms). */
  deadlineMs?: number;
  baseDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  log?: (event: Record<string, unknown>) => void;
  health?: HealthRegistry;
  /**
   * Single-flight key: identical concurrent requests (same key) share one provider call instead of
   * spending quota twice. Leave undefined to disable.
   */
  singleFlightKey?: string;
};

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Longest provider-requested wait we honour inside a single request. */
export const MAX_RETRY_AFTER_MS = 20_000;
/**
 * Default stage deadline: all providers unavailable → clean failure within ~45 s. Sized so a slow
 * Gemini attempt (30 s) still leaves the reserve needed to reach Groq.
 */
export const DEFAULT_DEADLINE_MS = 45_000;
/** Default per-attempt timeout. Successful Gemini calls were observed at up to ~22 s under load. */
export const DEFAULT_ATTEMPT_TIMEOUT_MS = 30_000;
/** Do not start an attempt with less budget than this. */
export const MIN_ATTEMPT_MS = 1_000;
/**
 * Budget held back for each later, currently-available target, so a slow or hanging model cannot
 * consume the whole stage deadline and starve a healthy fallback (e.g. Groq answers in < 2 s).
 */
export const RESERVE_PER_FALLBACK_MS = 5_000;

/** Clears provider health state (tests / manual recovery). */
export function resetQuotaState() {
  providerHealth.reset();
  inflight.clear();
}

/**
 * Single-flight key. Covers EVERYTHING that shapes the output — model chain, system prompt, input,
 * temperature, token limit and the full output schema — so callers that differ in any of them never
 * share a result. Only a hash is kept, never prompt text.
 */
export function flightKey(models: string[], parts: { kind: string; system: string; input: string; temperature: number; maxOutputTokens: number; schemaName?: string; schema?: unknown }) {
  return createHash("sha256").update(JSON.stringify([models, parts])).digest("hex");
}

type RouteResult = { output: ProviderOutput; metadata: GenerationMetadata };
const inflight = new Map<string, Promise<RouteResult>>();

/** What a failure says about the model's health (drives fallback and the circuit breaker). */
export function failureSignal(e: AiProviderError, timedOut: boolean): FailureSignal {
  if (timedOut) return "timeout";
  if (e.status === 503 || e.status === 504) return "overload";
  if (e.status === 429) return "rate_limit";
  if (e.status !== undefined && e.status >= 500) return "server_error";
  return "other";
}

/**
 * Try each target in order, sequentially (no parallel hedging: it would double quota use).
 *  - success → recorded (resets the model's failure state);
 *  - 503/504 → no retry on that model, its circuit opens, immediate fallback;
 *  - a model timeout → no retry on that model in this request, immediate fallback; it counts toward
 *    the model's failure threshold (two in a row open the circuit) but does not open it alone;
 *  - quota exhausted → skip until reset; auth → skip the provider; invalid request → next target;
 *  - other transients (429 rate limit, 500/502, network) → bounded retry with backoff or a short
 *    Retry-After hint, only if it fits in the remaining stage deadline;
 *  - the whole stage is bounded by `deadlineMs`; each attempt by min(model timeout, remaining budget).
 * Pure logic — unit-tested with fakes and fake timers.
 */
export function routeGeneration(
  targets: ProviderTarget[],
  base: Omit<ProviderCall, "model" | "signal">,
  opts: RouterOptions = {},
): Promise<RouteResult> {
  const key = opts.singleFlightKey;
  if (key) {
    const existing = inflight.get(key);
    if (existing) {
      opts.log?.({ event: "ai.single_flight_joined" });
      return existing.then((r) => ({ ...r, metadata: { ...r.metadata, singleFlight: "joined" as const } }));
    }
    const p = route(targets, base, opts).finally(() => inflight.delete(key));
    inflight.set(key, p);
    return p;
  }
  return route(targets, base, opts);
}

async function route(targets: ProviderTarget[], base: Omit<ProviderCall, "model" | "signal">, opts: RouterOptions): Promise<RouteResult> {
  if (targets.length === 0) throw new AiUnavailableError([]);
  const sleep = opts.sleep ?? defaultSleep;
  const now = opts.now ?? (() => performance.now());
  const baseDelay = opts.baseDelayMs ?? 600;
  const defaultTimeout = opts.timeoutMs ?? DEFAULT_ATTEMPT_TIMEOUT_MS;
  const deadline = opts.deadlineMs ?? DEFAULT_DEADLINE_MS;
  const attempts: ProviderAttempt[] = [];
  const authFailed = new Set<ProviderName>();
  const started = now();
  const remaining = () => deadline - (now() - started);
  const health = opts.health ?? providerHealth;

  // Budget to keep for targets after index i that could still be tried.
  const reserveAfter = (i: number) =>
    RESERVE_PER_FALLBACK_MS *
    targets.slice(i + 1).filter((t) => !authFailed.has(t.provider) && health.isAvailable(t.provider, t.model)).length;

  for (const [index, target] of targets.entries()) {
    if (authFailed.has(target.provider)) continue;
    if (remaining() < MIN_ATTEMPT_MS) break;
    if (!health.tryAcquire(target.provider, target.model)) {
      // Known-unavailable (quota, overload or cooldown): skip without spending a request.
      attempts.push({ provider: target.provider, model: target.model, status: "skipped", errorKind: "quota", latencyMs: 0 });
      continue;
    }
    for (let attempt = 0; attempt <= target.retries; attempt++) {
      const budget = remaining();
      if (budget < MIN_ATTEMPT_MS) break;
      const modelTimeout = target.timeoutMs ?? defaultTimeout;
      const attemptTimeout = Math.min(modelTimeout, Math.max(MIN_ATTEMPT_MS, budget - reserveAfter(index)));
      const t0 = now();
      const controller = new AbortController();
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, attemptTimeout);
      try {
        const output = await Promise.race([
          target.call({ ...base, model: target.model, signal: controller.signal }),
          // A provider that ignores the abort signal still cannot hold the stage past its timeout.
          new Promise<never>((_, reject) => controller.signal.addEventListener("abort", () => reject(new Error("timeout")), { once: true })),
        ]);
        const latency = now() - t0;
        health.recordSuccess(target.provider, target.model, latency);
        attempts.push({ provider: target.provider, model: target.model, status: "ok", latencyMs: Math.round(latency) });
        const metadata: GenerationMetadata = {
          requestedProvider: targets[0].provider,
          requestedModel: targets[0].model,
          provider: target.provider,
          model: output.model,
          fallbackUsed: target !== targets[0],
          latencyMs: Math.round(now() - started),
          usage: output.usage,
          attempts,
        };
        opts.log?.({ event: "ai.generation", ...metadata, attempts: attempts.length });
        return { output, metadata };
      } catch (err) {
        const latency = now() - t0;
        const e =
          err instanceof AiProviderError && !timedOut
            ? err
            : new AiProviderError(timedOut ? "timeout" : ((err as Error)?.name ?? "unknown error"), "transient", target.provider);
        // A timeout imposed only by the shrinking stage budget (not the model's own timeout) says
        // nothing about the model's health: do not open its circuit for it.
        const deadlineCut = timedOut && attemptTimeout < modelTimeout;
        const signal = failureSignal(e, timedOut);
        attempts.push({ provider: target.provider, model: target.model, status: "error", errorKind: e.kind, latencyMs: Math.round(latency) });
        if (!deadlineCut) health.recordFailure(target.provider, target.model, e.kind, latency, e.retryAfterMs, signal);
        opts.log?.({ event: "ai.attempt_failed", provider: target.provider, model: target.model, kind: e.kind, status: e.status, signal: deadlineCut ? "deadline" : signal });
        if (e.kind === "auth") {
          authFailed.add(target.provider);
          break;
        }
        if (deadlineCut || e.kind === "quota" || signal === "overload" || signal === "timeout") break;
        if (!e.retryable || attempt === target.retries) break;
        if (!health.isAvailable(target.provider, target.model)) break; // circuit just opened
        const hinted = e.retryAfterMs;
        if (hinted !== undefined && hinted > MAX_RETRY_AFTER_MS) break; // long wait: fall back instead
        const wait = Math.max(baseDelay * 2 ** attempt, hinted ?? 0);
        if (wait + MIN_ATTEMPT_MS + reserveAfter(index) > remaining()) break; // retry would not fit: fall back now
        await sleep(wait);
      } finally {
        clearTimeout(timer);
      }
    }
  }

  opts.log?.({ event: "ai.unavailable", attempts, elapsedMs: Math.round(now() - started) });
  throw new AiUnavailableError(attempts);
}
