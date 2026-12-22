/**
 * Benchmark isolation (Milestone 5 review, B3): production code must never read the Claimcheck
 * benchmark (gold labels, splits, annotations). Only the pure benchmark library in src/lib/claims
 * (schema / metrics / freeze — no file access) may define its types; everything that reads the data
 * lives in scripts/claims and tests.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx|mts|js|mjs)$/.test(f) ? [p] : [];
  });
const src = walk("src");

describe("benchmark isolation", () => {
  it("no production source references the benchmark data or its tooling", () => {
    // src/lib/claims may name its own hash namespace ("claimcheck-v1:"); it is checked for I/O below.
    const offenders = src.filter((f) => !f.startsWith(path.join("src", "lib", "claims")) && /eval\/datasets|claimcheck|scripts\/claims/i.test(readFileSync(f, "utf8")));
    expect(offenders).toEqual([]);
  });
  it("the benchmark library in src/lib/claims performs no file or network access", () => {
    for (const f of src.filter((x) => x.startsWith(path.join("src", "lib", "claims")))) {
      expect(readFileSync(f, "utf8"), f).not.toMatch(/node:fs|readFile|writeFile|fetch\(|process\.env/);
    }
  });
  it("the product imports the claim ENGINE only through the Verify Claim entry points — never the benchmark library", () => {
    // M5E: the engine is now a product feature. Allowed importers are explicit; the benchmark-only
    // modules (freeze = split hashing, metrics = evaluation) must never reach production code.
    const allowed = new Set([path.join("src", "lib", "verify", "server.ts"), path.join("src", "lib", "verify", "stance-completion.ts"), path.join("src", "app", "(app)", "actions.ts"), path.join("src", "app", "(app)", "verify", "verify-claim.tsx"), path.join("src", "app", "(app)", "verify", "verify-result.tsx"), path.join("src", "app", "dev", "verify-preview", "page.tsx"), path.join("src", "app", "dev", "verify-preview", "fixtures-view.tsx") /* dev-only fixtures, 404 in production */]);
    const importers = src.filter((f) => !f.startsWith(path.join("src", "lib", "claims")) && /lib\/claims\//.test(readFileSync(f, "utf8")));
    expect(importers.filter((f) => !allowed.has(f))).toEqual([]);
    for (const f of [...importers, ...src.filter((x) => x.startsWith(path.join("src", "lib", "claims")) && !/(freeze|metrics)\.ts$/.test(x))]) {
      expect(readFileSync(f, "utf8"), f).not.toMatch(/claims\/(freeze|metrics)["']|from "\.\/(freeze|metrics)"/);
    }
  });
});
