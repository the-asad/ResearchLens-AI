/**
 * Provider health registry and circuit breaker (per server instance), per provider:model.
 *
 *   closed     → requests flow. Generic transient failures count; FAILURE_THRESHOLD in a row opens.
 *   open       → skipped without spending a request until `unavailableUntil`.
 *                Opened by: quota exhaustion (until the provider's reset hint, ≤ 1 h), an explicit
 *                overload signal (HTTP 503/504 — opens immediately), or FAILURE_THRESHOLD consecutive
 *                health failures (timeouts, 429 rate limits, other 5xx, network errors).
 *                A single timeout does NOT open the circuit: a healthy-but-slow model (observed up to
 *                ~22 s under load) must not be sidelined by one slow answer.
 *   Non-health failures (rejected/invalid output, safety blocks, auth) never count toward opening.
 *   half-open  → after the cooldown exactly ONE probe request is admitted (a lease); concurrent
 *                requests keep skipping. Probe success closes the circuit; probe failure re-opens it
 *                with a doubled cooldown (capped).
 *
 * Success always resets the consecutive-failure count (Milestone 5B fix: the router previously never
 * reported successes, so scattered failures eventually tripped a healthy model). Pure; injectable clock.
 */
import type { AiErrorKind, ProviderName } from "./types";

export type CircuitState = "closed" | "open" | "half-open";
export type FailureSignal = "overload" | "timeout" | "rate_limit" | "server_error" | "other";

export type HealthState = {
  key: string;
  provider: ProviderName;
  model: string;
  ok: number;
  failures: number;
  consecutiveFailures: number;
  lastErrorKind?: AiErrorKind;
  lastSignal?: FailureSignal;
  lastLatencyMs?: number;
  state: CircuitState;
  unavailableUntil?: number; // epoch ms while open
  reason?: "quota" | "cooldown" | "overload";
  /** Consecutive failed half-open probes; doubles the cooldown. */
  reopenCount: number;
  probeLeaseUntil?: number;
};

/** Generic transient failures in a row before the circuit opens. */
export const FAILURE_THRESHOLD = 2;
/** Kept for compatibility with earlier callers/tests. */
export const COOLDOWN_AFTER_FAILURES = FAILURE_THRESHOLD;
export const COOLDOWN_MS = 30_000;
/** A model that answered 503/504 is skipped for this long (doubling on failed probes). */
export const OVERLOAD_COOLDOWN_MS = 90_000;
export const MAX_COOLDOWN_MS = 10 * 60 * 1000;
export const MAX_QUOTA_SKIP_MS = 60 * 60 * 1000;
/** A half-open probe that never reports back frees its lease after this long. */
export const PROBE_LEASE_MS = 60_000;

export function createHealthRegistry(now: () => number = () => Date.now()) {
  const states = new Map<string, HealthState>();
  const get = (provider: ProviderName, model: string) => {
    const key = `${provider}:${model}`;
    let s = states.get(key);
    if (!s) states.set(key, (s = { key, provider, model, ok: 0, failures: 0, consecutiveFailures: 0, state: "closed", reopenCount: 0 }));
    return s;
  };
  const open = (s: HealthState, ms: number, reason: HealthState["reason"]) => {
    s.state = "open";
    s.reason = reason;
    s.unavailableUntil = now() + ms;
    s.probeLeaseUntil = undefined;
  };
  const backoff = (s: HealthState, base: number) => Math.min(MAX_COOLDOWN_MS, base * 2 ** s.reopenCount);

  return {
    /** Non-mutating view (status pages): would a request be admitted now? */
    isAvailable(provider: ProviderName, model: string) {
      const s = get(provider, model);
      if (s.state === "closed") return true;
      if (s.state === "open") return (s.unavailableUntil ?? 0) <= now();
      return (s.probeLeaseUntil ?? 0) <= now(); // half-open: only if no live probe
    },
    /**
     * Admission control used by the router. Closed → true. Open past its cooldown → becomes
     * half-open and admits this caller as the single probe. Otherwise false (skip, no request).
     */
    tryAcquire(provider: ProviderName, model: string): boolean {
      const s = get(provider, model);
      if (s.state === "closed") return true;
      const t = now();
      if (s.state === "open" && (s.unavailableUntil ?? 0) > t) return false;
      if (s.state === "half-open" && (s.probeLeaseUntil ?? 0) > t) return false;
      s.state = "half-open";
      s.probeLeaseUntil = t + PROBE_LEASE_MS;
      return true;
    },
    recordSuccess(provider: ProviderName, model: string, latencyMs: number) {
      const s = get(provider, model);
      s.ok++;
      s.consecutiveFailures = 0;
      s.lastLatencyMs = Math.round(latencyMs);
      s.state = "closed";
      s.unavailableUntil = undefined;
      s.reason = undefined;
      s.reopenCount = 0;
      s.probeLeaseUntil = undefined;
    },
    recordFailure(provider: ProviderName, model: string, kind: AiErrorKind, latencyMs: number, retryAfterMs?: number, signal: FailureSignal = "other") {
      const s = get(provider, model);
      const wasProbe = s.state === "half-open";
      // Only health signals count: a rejected output or an auth problem says nothing about availability.
      const healthFailure = kind === "transient" || kind === "quota";
      s.failures++;
      if (healthFailure) s.consecutiveFailures++;
      s.lastErrorKind = kind;
      s.lastSignal = signal;
      s.lastLatencyMs = Math.round(latencyMs);
      if (wasProbe && healthFailure) s.reopenCount++;
      const hint = Math.min(retryAfterMs ?? 0, MAX_QUOTA_SKIP_MS);
      if (kind === "quota") {
        open(s, Math.min(retryAfterMs ?? MAX_QUOTA_SKIP_MS, MAX_QUOTA_SKIP_MS), "quota");
      } else if (kind === "transient" && signal === "overload") {
        open(s, Math.max(backoff(s, OVERLOAD_COOLDOWN_MS), hint), "overload");
      } else if (kind === "transient" && (wasProbe || s.consecutiveFailures >= FAILURE_THRESHOLD)) {
        open(s, Math.max(backoff(s, COOLDOWN_MS), hint), "cooldown");
      } else if (wasProbe) {
        // A non-transient probe failure (e.g. invalid request) says nothing about health: close again.
        s.state = "closed";
        s.probeLeaseUntil = undefined;
      }
    },
    snapshot(): HealthState[] {
      return [...states.values()].map((s) => ({ ...s }));
    },
    reset() {
      states.clear();
    },
  };
}

export type HealthRegistry = ReturnType<typeof createHealthRegistry>;

/** Process-wide registry used by the router. */
export const providerHealth = createHealthRegistry();
