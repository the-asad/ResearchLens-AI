"use client";

import { useEffect, useState, useTransition } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import { Composer, ResultSkeleton, scopeText, type ScopeProject } from "@/components/app/scope-picker";
import { Button } from "@/components/ui/button";
import { Label, Textarea } from "@/components/ui/input";
import { ClaimExamples } from "@/components/app/examples";
import { backTo } from "@/components/app/lessons/parts";
import { VerifyLessons } from "@/components/app/lessons/verify-lessons";
import type { VerifyClaimView } from "@/lib/claims/product";
import { plural } from "@/lib/document-view";
import type { Guide } from "@/lib/guide-types";
import { takeDraft } from "@/lib/draft";
import { cn } from "@/lib/utils";
import { verifyClaimAction, type VerifyClaimResponse } from "../actions";
import { Result, VERDICT_LABEL } from "./verify-result";

export type VerifyProject = ScopeProject;
type Run = { id: number; claim: string; scope: string; response?: VerifyClaimResponse };

export function VerifyClaim({ projects, initialProjectId, initialPaperId, guides }: { projects: VerifyProject[]; initialProjectId: string; initialPaperId?: string; guides: Record<string, Guide> }) {
  const [projectId, setProjectId] = useState(initialProjectId);
  const [selectedDocs, setSelectedDocs] = useState<string[]>(initialPaperId ? [initialPaperId] : []);
  const [claim, setClaim] = useState("");
  const [runs, setRuns] = useState<Run[]>([]);
  const [pending, start] = useTransition();
  const project = projects.find((p) => p.id === projectId)!;
  const pages = new Map(projects.flatMap((p) => p.documents.map((d) => [d.id, d.pages] as const)));

  // A claim written on the dashboard arrives here, still unsent.
  useEffect(() => {
    const t = window.setTimeout(() => {
      const draft = takeDraft("verify");
      if (draft) setClaim(draft);
    }, 0);
    return () => clearTimeout(t);
  }, []);

  function submit() {
    const c = claim.trim();
    if (c.length < 8 || pending) return;
    const id = Date.now();
    const scope = scopeText(selectedDocs.length, project);
    setRuns((r) => [{ id, claim: c, scope }, ...r]);
    start(async () => {
      const response = await verifyClaimAction({ projectId, documentIds: selectedDocs, claim: c });
      setRuns((r) => r.map((x) => (x.id === id ? { ...x, response } : x)));
    });
  }

  return (
    <div>
      <Composer
        id="verify-project"
        projects={projects}
        projectId={projectId}
        selected={selectedDocs}
        onProject={(id) => {
          setProjectId(id);
          setSelectedDocs([]);
        }}
        onToggle={(id) => setSelectedDocs((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <Label htmlFor="claim">The claim</Label>
          <Textarea id="claim" value={claim} onChange={(e) => setClaim(e.target.value)} maxLength={600} rows={2} placeholder="Write one factual statement." aria-describedby="claim-hint" className="well composer-field" />
          <div className="composer-foot">
            <p id="claim-hint">One factual statement works best. Opinions cannot be checked.</p>
            <Button type="submit" size="lg" disabled={pending || claim.trim().length < 8} className="w-full sm:w-auto">
              {pending && <Loader2 className="size-4 animate-spin" aria-hidden />}
              {pending ? "Reading your papers…" : "Verify claim"}
            </Button>
          </div>
        </form>
      </Composer>

      <p role="status" className="sr-only">{announcement(runs[0])}</p>

      {runs.length === 0 && (
        <>
        <ClaimExamples guide={guides[projectId]} onPick={(c) => { setClaim(c); backTo("claim"); }} />
        <section className="desk-section" aria-labelledby="how-title">
          <h2 id="how-title" className="desk-title">How a verdict is reached</h2>
          <ol className="slab order order-5">
            <li><h3>Claim parts</h3><p>A claim that says two things is checked as two parts.</p></li>
            <li><h3>Evidence</h3><p>Passages that bear on each part are found in each paper.</p></li>
            <li><h3>Positions</h3><p>Each paper takes one position, however many passages it has.</p></li>
            <li><h3>Matrix</h3><p>The positions are set side by side, with their pages.</p></li>
            <li><h3>Verdict</h3><p>It follows from the matrix. If evidence is missing, it says so.</p></li>
          </ol>
        </section>
        <VerifyLessons examples={guides[projectId]?.claims.length ? guides[projectId].claims.map((c) => c.claim) : ["The base model uses 8 attention heads.", "The model was trained on 32 GPUs."]} onPick={setClaim} />
        </>
      )}
      <div className={cn("grid grid-cols-1 gap-10", runs.length > 0 && "mt-10")}>
        {runs.map((r) => <RunView key={r.id} run={r} pages={pages} />)}
      </div>
    </div>
  );
}

function announcement(run?: Run) {
  if (!run) return "";
  const r = run.response;
  if (!r) return "Checking the claim against your papers.";
  return r.ok ? `Verdict: ${VERDICT_LABEL[r.view.verdict]}. ${r.view.headline}.` : r.message;
}

/** What was done with the claim, in order and in its own numbers. The verdict is only named, not given away. */
function Trail({ view, scope }: { view: VerifyClaimView; scope: string }) {
  const passages = view.papers.reduce((n, p) => n + new Set(p.evidence.map((e) => e.ref)).size, 0);
  const taking = view.papers.filter((p) => p.positions.some((x) => x.position !== "NO_POSITION")).length;
  const steps = [`Checked against ${scope}`];
  if (view.atoms.length > 1) steps.push(plural(view.atoms.length, "claim part"));
  if (passages) steps.push(`${plural(passages, "passage")} read`);
  if (view.papers.length) steps.push(taking ? `${plural(taking, "paper")} with a position` : "no paper takes a position");
  return <ol className="found">{steps.map((s) => <li key={s}>{s}</li>)}</ol>;
}

function RunView({ run, pages }: { run: Run; pages: Map<string, number | null> }) {
  const r = run.response;
  return (
    <article className="result" aria-busy={!r}>
      <header>
        <h2>“{run.claim}”</h2>
        {r?.ok ? <Trail view={r.view} scope={run.scope} /> : <p className="found">{r ? "Checked against" : "Checking against"} {run.scope}</p>}
      </header>
      {!r ? (
        <ResultSkeleton kind="verdict" text="The claim is split into parts, evidence is found in each paper, and every passage is read against it. This can take a while." />
      ) : r.ok ? (
        <Result view={r.view} runId={run.id} pages={pages} />
      ) : (
        <p className="flex items-start gap-2.5 px-5 py-7 text-base text-danger sm:px-7"><AlertTriangle className="mt-1 size-4 shrink-0" aria-hidden />{r.message}</p>
      )}
    </article>
  );
}
