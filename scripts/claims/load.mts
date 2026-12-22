/**
 * The ONLY sanctioned way to read Claimcheck claims for evaluation.
 * train/dev: free. test: requires { final: true, purpose } AND env CLAIMCHECK_FINAL=1, and every access
 * is appended to eval/results/m5/claimcheck-test-access.log (once it is non-empty, test labels are
 * locked — see build-claimcheck.mts). Never tune thresholds, prompts or models on test.
 */
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { Dataset, type Claim } from "../../src/lib/claims/schema";

export type Split = "train" | "dev" | "test";
const DATASET = "eval/datasets/claimcheck-v1.json";
const SPLIT = "eval/datasets/claimcheck-v1.split.json";
export const TEST_ACCESS_LOG = "eval/results/m5/claimcheck-test-access.log";

export function loadClaimcheck(splits: Split[], opts: { final?: boolean; purpose?: string } = {}): (Claim & { split: Split })[] {
  if (splits.includes("test")) {
    if (!opts.final || process.env.CLAIMCHECK_FINAL !== "1" || !opts.purpose) {
      throw new Error("The Claimcheck test split is frozen: pass { final: true, purpose } and set CLAIMCHECK_FINAL=1 for a final, logged evaluation. Use train/dev for development.");
    }
    mkdirSync("eval/results/m5", { recursive: true });
    let commit = "unknown";
    try { commit = execSync("git rev-parse --short HEAD").toString().trim(); } catch { /* not a git checkout */ }
    appendFileSync(TEST_ACCESS_LOG, `${new Date().toISOString()}\t${commit}\t${opts.purpose.replace(/\s+/g, " ")}\n`);
  }
  const ds = Dataset.parse(JSON.parse(readFileSync(DATASET, "utf8")));
  const split = JSON.parse(readFileSync(SPLIT, "utf8")) as { claims: Record<string, { split: Split }> };
  return ds.claims.filter((c) => splits.includes(split.claims[c.id]?.split)).map((c) => ({ ...c, split: split.claims[c.id].split }));
}
