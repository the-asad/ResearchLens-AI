# ADR 0013 — Provider reliability: stage deadlines, per-model timeouts, circuit breaker

**Status:** accepted (Milestone 5B; revised after the M5 pre-commit review). **Scope:** generation gateway
(`src/lib/ai/router.ts`, `health.ts`, `index.ts`), interactive query embeddings
(`src/lib/rag/embeddings.ts`), outage handling in `src/lib/rag/pipeline.ts`.

## Context
During the Milestone 4 end-to-end run two Research Chat questions took **170 s and 246 s** while Gemini
was overloaded (HTTP 503 "high demand", then silent hangs). The audit found:

1. **Bug — successes were never recorded.** `routeGeneration` never called `health.recordSuccess`, so a
   model's consecutive-failure count never reset; scattered failures eventually put a healthy model into
   cooldown. Reproduced by `tests/ai/router-health-bug.test.ts` (fails on the Milestone 4 router:
   0 successes recorded after 7 requests).
2. **No stage deadline:** 60 s per attempt × (3 primary + 2 fallback + 2 Groq) attempts ≈ 420 s worst case.
3. **503 and timeouts were retried on the same model**, although both signal trouble.
4. Query embeddings: 60 s timeout × 3 attempts, plus honoured retry hints up to 65 s.

The same run also showed that **successful Gemini calls can be slow under load**: one successful grader
attempt took ≈ 21.6 s and an answer ≈ 19.5 s. (A first version of this ADR used a 20 s Gemini timeout
and opened the circuit on a single timeout; the pre-commit review caught that it would have abandoned that
successful call. Corrected below.)

## Decision
- **Success resets** the model's failure state (closes its circuit).
- **Stage deadline** (default 45 s, `AI_STAGE_DEADLINE_MS`) across all providers, models and retries.
- **Per-model attempt timeouts:** Gemini 30 s, Groq 15 s (`AI_GEMINI_TIMEOUT_MS`, `AI_GROQ_TIMEOUT_MS`) —
  ~40 % headroom over the slowest successful Gemini call observed.
- **Budget reserve:** each attempt keeps 5 s per later, currently-available target, so a hanging model
  cannot starve a healthy fallback (two hanging Gemini models still leave Groq its turn).
- **HTTP 503/504 = explicit overload:** no retry on that model, its circuit opens for 90 s (doubling after
  failed probes, capped at 10 min), immediate fallback.
- **Timeout:** no retry on that model *in this request* (immediate fallback), but it only **counts toward**
  the failure threshold — one slow answer does not sideline a healthy model; two in a row open the circuit.
- **Quota exhaustion:** skip until the provider's reset hint (≤ 1 h), 0 ms, no request.
- **Other transients** (429 rate limit, 500/502, network): at most one retry with backoff, or a provider
  `Retry-After` hint ≤ 20 s — only if it fits in the remaining budget; longer hints fall back immediately.
- **Only health failures count** toward opening a circuit (transient / quota). A rejected structured
  output, a safety block or an auth error never does.
- **Half-open recovery:** after the cooldown exactly one probe request is admitted (60 s lease);
  concurrent requests keep skipping; probe success closes, probe failure re-opens with a doubled cooldown.
- A timeout imposed **only by the shrinking stage budget** does not count against the model's health.
- **Single-flight:** identical concurrent requests share one provider call. The key hashes the model
  chain, system prompt, input, temperature, token limit and the full output schema; a request that joins
  another's call is reported as `shared` and not counted as a new LLM request. **No parallel hedging**.
- **Outage short-circuit:** if the grader stage finds no provider reachable (`isProviderOutage`), the
  pipeline skips generation and returns the retrieved evidence with status `unavailable` instead of
  spending a second deadline on the same dead providers. A grader whose output was *rejected* (not an
  outage) still lets generation try.
- **Query embeddings** (interactive): 10 s timeout, no retry after a timeout, at most one quick retry
  for a fast transient with a ≤ 2 s hint. On failure retrieval falls back to lexical search (existing).
  Ingestion keeps its patient retries (background, latency-insensitive).

## Measured (deterministic simulation, virtual time, one request, cold health state)
Same fake providers against the Milestone 4 router (`main`) and the final router; no API calls.

| scenario | before (main) | after (M5B) |
|---|---|---|
| healthy Gemini (1.5 s) | 1.5 s, 1 call | 1.5 s, 1 call |
| slow but healthy Gemini (22 s) | 22.0 s, 1 call | 22.0 s, 1 call (not abandoned) |
| Gemini 503 (both models), Groq ok | 4.3 s, 6 calls | 1.0 s, 3 calls |
| Gemini primary hangs, fallback ok | 183.3 s, 4 calls | 31.5 s, 2 calls |
| Gemini hangs (both models), Groq ok | 302.8 s, 6 calls | 40.4 s, 3 calls |
| Gemini daily quota (both), Groq ok | 0.8 s, 3 calls | 0.8 s, 3 calls |
| Groq failing, Gemini healthy | 1.5 s, 1 call | 1.5 s, 1 call |
| all providers hanging | 423.0 s, 7 calls | 45.0 s, 3 calls |
| all providers 503 | 5.1 s, 7 calls | 0.9 s, 3 calls |

Subsequent requests in the same instance skip open circuits (0 ms, no request) until a half-open probe
succeeds. Whole question with every provider down: ≤ ~45 s (grader stage) + retrieval, and the evidence is
returned without an answer.

**Trade-off accepted:** the all-down worst case is ~45 s rather than 30 s, so that slow-but-successful
Gemini calls are kept. The alternative (30 s deadline, 20 s timeout) would route such calls to the
smaller fallback model.

## Consequences / limits
- Health state is per server instance (serverless instances do not share it): the breaker mainly helps
  within one question (grader → answer) and within a warm instance. When deployed with real concurrency,
  share only a best-effort "open until" timestamp per model (Postgres row with expiry, or Redis); never
  block a request on reading it; keep failure counting local.
- Quota skips are capped at 1 h while Gemini's daily reset hint is ~20 h: one failed probe per hour per
  exhausted model per instance (it costs no quota).
- If the stage budget runs out after a half-open probe is admitted but before it is sent, the probe lease
  stays held until it expires (60 s).
- A request that joins an in-flight call is bound by the first caller's deadline.
- Interactive query embeddings share the per-process embedding pacer with ingestion.
- Timeout values come from observed latencies (few samples), not from any benchmark split; revisit with
  logged p95/p99 once more traffic exists.
