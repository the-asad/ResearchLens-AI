import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { verifyClaim, type EvidenceRetriever } from "@/lib/claims/verify";
import { ruleBasedDecomposer, type Decomposer } from "@/lib/claims/decomposition";
import { buildView, notVerifiableView, type VerifyClaimView } from "@/lib/claims/product";
import type { StanceClassifier } from "@/lib/claims/stance";
import type { EvidenceUnit, Stance } from "@/lib/claims/model";
import "@/components/app/workspace.css";
import "@/components/app/pages.css";
import { FixturesView } from "./fixtures-view";

/**
 * DEVELOPMENT-ONLY styling harness for every Verify Claim verdict state (Milestone 5E UI pass).
 * Renders deterministic FIXTURES through the real engine and view layer with fake retrievers and fake
 * stance classifiers: no network, no provider calls, no database. Returns 404 in production builds.
 */
export const metadata: Metadata = { title: "Verify Claim — verdict styles (dev)" };

const PAPERS = { A: ["aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "Fixture Paper A: Attention Variants"], B: ["bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", "Fixture Paper B: Efficient Training"] } as const;
let n = 0;
const unit = (text: string, paper: keyof typeof PAPERS = "A", over: Partial<EvidenceUnit> = {}): Partial<EvidenceUnit> => ({
  id: `fx${++n}`, chunkId: `fx${n}`, documentId: PAPERS[paper][0], documentTitle: PAPERS[paper][1], pageStart: 3 + (n % 5), pageEnd: 3 + (n % 5),
  section: "4 Experiments", modality: "prose", text, derivation: "pdf_text", confidence: null, retrieval: { rank: n, score: 0.8, method: "dense" }, sourceRole: "unknown", documentKind: "paper", ...over,
});
const byPrefix = (outage = false): StanceClassifier => ({
  id: "fixture", version: "1", kind: "baseline", usesNetwork: false, usesGenerativeModel: false,
  classify: async (inputs) => inputs.map(({ evidence }) => {
    if (outage) return { stance: "NEUTRAL" as const, confidence: 0, meta: { degraded: true } };
    const s: Stance = evidence.text.startsWith("[S]") ? "SUPPORTS" : evidence.text.startsWith("[X]") ? "CONTRADICTS" : evidence.text.startsWith("[Q]") ? "QUALIFIES" : "NEUTRAL";
    return s === "NEUTRAL" ? { stance: s, confidence: 0.9 } : { stance: s, confidence: 0.9, quote: evidence.text.slice(4, 60).split("|")[0].trim(), meta: { provider: "fixture", model: "none" } };
  }),
});
async function view(text: string, units: Partial<EvidenceUnit>[] | ((atom: string) => Partial<EvidenceUnit>[]), opts: { outage?: boolean; decomposer?: Decomposer } = {}): Promise<VerifyClaimView> {
  const retrieve: EvidenceRetriever = async (atom) => ({
    ok: true, units: typeof units === "function" ? units(atom.proposition) : units,
    info: { mode: "dense", candidates: 24, kept: 8, duplicatesRemoved: 0, embeddingCalls: 0, embeddingCacheHits: 1, timings: { scope_ms: 0, embed_query_ms: 0, dense_ms: 0 } },
  });
  const r = await verifyClaim({ decomposer: opts.decomposer ?? ruleBasedDecomposer, retrieve, stance: byPrefix(opts.outage), now: () => 0 }, { id: "fixture", text, projectId: "fixture", documentIds: null });
  return buildView(r);
}

export default async function VerifyPreviewPage() {
  if (process.env.NODE_ENV === "production") notFound();
  const tableText = "[S] base | N = 6 | d_model = 512 | h = 8 | train steps = 100K | BLEU (dev) = 25.8";
  const views: [string, VerifyClaimView][] = [
    ["SUPPORTED", await view("Model Z uses 8 attention heads.", [unit("[S] In this work we employ h = 8 parallel attention layers, or heads."), unit(tableText, "A", { modality: "table", section: "Table 3" }), unit("Unrelated passage about optimisers.")])],
    ["CONTRADICTED", await view("Model Z was trained on 32 GPUs.", [unit("[X] We trained our models on one machine with 8 GPUs."), unit("[X] Training took 3.5 days on 8 GPUs.", "B")])],
    ["PARTIALLY_SUPPORTED (multi-part)", await view("Model Z uses 8 attention heads and was trained for 100,000 steps.", (a) => (a.includes("heads") ? [unit("[S] We employ h = 8 parallel attention heads.")] : [unit("A passage about learning-rate warmup.")]))],
    ["MIXED_EVIDENCE", await view("Removing objective Q improves downstream accuracy.", [unit("[S] Removing Q matches or slightly improves downstream task performance."), unit("[X] Removing Q hurts performance on QNLI and MNLI.", "B")])],
    ["INSUFFICIENT_EVIDENCE", await view("Model Z was evaluated on Mars.", [unit("A passage about evaluation datasets."), unit("Another topical passage.", "B")])],
    ["NOT_VERIFIABLE", notVerifiableView("Researchers should stop using recurrent networks.", "should")],
    ["UNAVAILABLE", await view("Model Z uses 8 attention heads.", [unit("[S] We employ h = 8 heads.")], { outage: true })],
  ];
  return (
    <main className="mx-auto max-w-6xl space-y-10 px-4 py-8">
      <div>
        <h1 className="page-title">Verify Claim verdict styles</h1>
        <p className="mt-1 text-sm text-muted">Development-only fixtures rendered through the real engine and view layer. Not available in production.</p>
      </div>
      <FixturesView views={views} />
    </main>
  );
}
