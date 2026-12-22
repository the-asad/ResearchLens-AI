"use client";

import { Fragment, useState } from "react";
import { AlertTriangle, ArrowDown, ChevronDown, CircleCheck, CircleHelp, CircleMinus, CircleX, CloudOff, MessageCircleQuestion, Scale, TriangleAlert, type LucideIcon } from "lucide-react";
import { evidenceKind, EvidenceType } from "@/components/app/evidence-type";
import { PageLocator } from "@/components/app/page-locator";
import { Scenes } from "@/components/app/scenes";
import { pageLabel, PageLink, reveal } from "@/components/app/scope-picker";
import { Badge, type Tone } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { EvidenceView, PaperView, ProductVerdict, VerifyClaimView } from "@/lib/claims/product";

/**
 * Verify Claim result, in the order a reader should judge it: evidence and paper positions, the matrix,
 * then the verdict. Each state has its own icon, words and colour; colour never works alone.
 */
const VERDICT: Record<ProductVerdict, { label: string; tone: Tone; icon: LucideIcon }> = {
  SUPPORTED: { label: "Supported", tone: "success", icon: CircleCheck },
  CONTRADICTED: { label: "Contradicted", tone: "danger", icon: CircleX },
  PARTIALLY_SUPPORTED: { label: "Partially supported", tone: "warning", icon: TriangleAlert },
  MIXED_EVIDENCE: { label: "Mixed evidence", tone: "warning", icon: Scale },
  INSUFFICIENT_EVIDENCE: { label: "Insufficient evidence", tone: "warning", icon: CircleHelp },
  NOT_VERIFIABLE: { label: "Not verifiable", tone: "neutral", icon: MessageCircleQuestion },
  UNAVAILABLE: { label: "Unavailable", tone: "neutral", icon: CloudOff },
};
export const VERDICT_LABEL = Object.fromEntries(Object.entries(VERDICT).map(([k, v]) => [k, v.label])) as Record<ProductVerdict, string>;

const STANCE: Record<string, { label: string; tone: Tone }> = {
  SUPPORTS: { label: "Supports", tone: "success" },
  CONTRADICTS: { label: "Contradicts", tone: "danger" },
  QUALIFIES: { label: "Qualifies", tone: "warning" },
  NEUTRAL: { label: "Does not decide", tone: "neutral" },
};
const POSITION: Record<string, { label: string; tone: Tone; icon: LucideIcon }> = {
  SUPPORTS: { label: "Supports", tone: "success", icon: CircleCheck },
  CONTRADICTS: { label: "Contradicts", tone: "danger", icon: CircleX },
  MIXED_WITHIN_PAPER: { label: "Both (different settings)", tone: "warning", icon: Scale },
  QUALIFIES: { label: "Qualifies", tone: "warning", icon: TriangleAlert },
  NO_POSITION: { label: "No position", tone: "neutral", icon: CircleMinus },
};

function Position({ value }: { value: string }) {
  const p = POSITION[value];
  return <Badge tone={p.tone} className="whitespace-normal py-0.5 leading-snug"><p.icon className="size-3.5 shrink-0" aria-hidden />{p.label}</Badge>;
}

function Refs({ refs, active, onPick, empty = null }: { refs: string[]; active: string | null; onPick: (ref: string) => void; empty?: React.ReactNode }) {
  if (!refs.length) return empty;
  return <>{refs.map((ref) => <button key={ref} type="button" className="eid mr-1" data-on={active === ref} onClick={() => onPick(ref)} aria-label={`Show evidence ${ref}`}>{ref}</button>)}</>;
}

export function Result({ view, runId, pages }: { view: VerifyClaimView; runId: number; pages?: Map<string, number | null> }) {
  const [active, setActiveRef] = useState<string | null>(null);
  const pick = (ref: string) => {
    setActiveRef(ref);
    reveal(`evidence-${runId}-${ref}`);
  };
  const hasMatrix = view.matrix.length > 0;
  return (
    <>
      {view.atoms.length > 1 && (
        <div className="parts">
          <h3 className="section-title">The claim, in {view.atoms.length} parts</h3>
          <ol>{view.atoms.map((a, i) => <li key={a.id}><b>{i + 1}</b><span>{a.text}</span></li>)}</ol>
        </div>
      )}
      {view.papers.length > 0 && (
        <div className="verify-evidence">
          <div className="flex flex-wrap items-baseline justify-between gap-x-6">
            <h3 className="section-title">What each paper says</h3>
            <a href={`#verdict-${runId}`} className="text-link gap-1.5">Go to the verdict<ArrowDown className="size-4" aria-hidden /></a>
          </div>
          <div className="mt-4 grid grid-cols-1 gap-8">
            {view.papers.map((p) => <Paper key={p.documentId} p={p} active={active} runId={runId} pages={pages?.get(p.documentId)} />)}
          </div>
        </div>
      )}
      <div className="verify-close">
        {hasMatrix && <Matrix view={view} active={active} pick={pick} />}
        <div id={`verdict-${runId}`} className="scroll-mt-6">
          <Ruling view={view} active={active} pick={pick} />
        </div>
      </div>
      <WhyPanel view={view} />
      <Scenes />
    </>
  );
}

/** The strongest element on the page, and the last one: it rests on everything beside it. */
function Ruling({ view, active, pick }: { view: VerifyClaimView; active: string | null; pick: (ref: string) => void }) {
  const v = VERDICT[view.verdict];
  const conflicts = view.numericChecks.filter((c) => c.conflict);
  return (
    <div role="group" className="ruling" aria-label="Verdict" data-tone={v.tone} data-scene>
      <div className="ruling-head">
        <span className="ruling-seal" aria-hidden><v.icon strokeWidth={1.5} /></span>
        <div>
          <h3><span className="sr-only">Verdict: </span>{v.label}</h3>
          <p>{view.headline}.</p>
        </div>
      </div>
      <div className="ruling-body">
      <ul className="grid max-w-[68ch] gap-3 text-base">
        {view.explanation.map((s, i) => (
          <li key={i} className="break-words">{s.text.charAt(0).toUpperCase() + s.text.slice(1)} <Refs refs={s.refs} active={active} onPick={pick} /></li>
        ))}
      </ul>
      {view.atoms.length > 0 && (
        <div className="mt-6">
          <h4 className="text-[15px] font-medium">{view.atoms.length > 1 ? "Part by part" : "The part that was checked"}</h4>
          <ol className="mt-2 grid gap-3">
            {view.atoms.map((a, i) => {
              const av = VERDICT[a.verdict];
              return <li key={a.id} className="grid grid-cols-[20px_minmax(0,1fr)] text-base"><span className="text-muted">{i + 1}.</span><span className="break-words">{a.text}<span className="mt-1 block"><Badge tone={av.tone}><av.icon className="size-3.5" aria-hidden />{av.label}</Badge></span></span></li>;
            })}
          </ol>
        </div>
      )}
      {conflicts.length > 0 && (
        <p className="mt-6 flex items-start gap-2.5 rounded-lg bg-warning-soft px-4 py-3 text-[15px] text-warning">
          <AlertTriangle className="mt-1 size-4 shrink-0" aria-hidden />
          The automatic number check reads {conflicts.map((c) => c.ref).join(", ")} the opposite way. Check those numbers in the paper before relying on this verdict.
        </p>
      )}
      <p className="mt-6 text-sm text-muted">{view.strength}</p>
      </div>
    </div>
  );
}

/** One row for each paper and part of the claim. A row opens to show the words its position rests on. */
function Matrix({ view, active, pick }: { view: VerifyClaimView; active: string | null; pick: (ref: string) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const multi = view.atoms.length > 1;
  const part = (id: string) => view.atoms.findIndex((a) => a.id === id) + 1;
  const evidence = new Map(view.papers.flatMap((p) => p.evidence.map((e) => [`${e.atomId}:${e.ref}`, e] as const)));
  const cols = multi ? 6 : 5;
  return (
    <div className="min-w-0">
      <h3 className="section-title">Evidence matrix</h3>
      <p className="mt-1 text-[15px] text-muted">One paper, one position{multi && " for each part of the claim"}. Open a row to read what it rests on.</p>
      {/* Phones read it as cards; the roles keep it a table for assistive technology. */}
      <table role="table" className="matrix">
        <caption className="sr-only">The position each paper takes, with its evidence and pages</caption>
        <thead role="rowgroup">
          <tr role="row"><th role="columnheader" scope="col">Paper</th>{multi && <th role="columnheader" scope="col">Claim part</th>}<th role="columnheader" scope="col">Position</th><th role="columnheader" scope="col">Evidence</th><th role="columnheader" scope="col">Page</th><th role="columnheader" scope="col"><span className="sr-only">Details</span></th></tr>
        </thead>
        <tbody role="rowgroup">
          {view.matrix.map((m) => {
            const id = `${m.atomId}-${m.documentId}`;
            const shown = m.refs.map((ref) => evidence.get(`${m.atomId}:${ref}`)).filter((e): e is EvidenceView => !!e);
            const isOpen = open === id && shown.length > 0;
            return (
              <Fragment key={id}>
                <tr role="row" data-on={isOpen || (active != null && m.refs.includes(active))} data-open={isOpen}>
                  <th role="rowheader" scope="row">{m.paper}</th>
                  {multi && <td role="cell" data-label="Claim part">{part(m.atomId)}</td>}
                  <td role="cell"><Position value={m.position} /></td>
                  <td role="cell" data-label="Evidence">{m.refs.length ? <span className="matrix-refs"><Refs refs={m.refs} active={active} onPick={pick} /></span> : <span className="text-muted">None that decides it</span>}</td>
                  <td role="cell" data-label="Page" className="matrix-pages">{m.refs.length ? m.pages : ""}</td>
                  <td role="cell" className="matrix-more">{shown.length > 0 && <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : id)}><span>{isOpen ? "Close" : "Read"}<span className="sr-only"> the evidence from {m.paper}{multi && `, part ${part(m.atomId)}`}</span></span><ChevronDown className="size-4" aria-hidden /></button>}</td>
                </tr>
                {isOpen && (
                  <tr role="row" className="matrix-detail"><td role="cell" colSpan={cols}>
                    <ul>{shown.map((e) => <li key={e.ref}><span className="eid">{e.ref}</span><p>{e.quote ? <span className="hl">{e.quote}</span> : e.text}</p><PageLink documentId={e.documentId} page={e.pageStart} title={e.documentTitle} /></li>)}</ul>
                  </td></tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Paper({ p, active, runId, pages }: { p: PaperView; active: string | null; runId: number; pages?: number | null }) {
  const positions = [...new Set(p.positions.map((x) => x.position))];
  const silent = positions.every((x) => x === "NO_POSITION");
  const list = bearingFirst(p.evidence);
  const cards = (
    <div className={cn("mt-3 grid grid-cols-1 gap-4", list.length > 1 && "lg:grid-cols-2")}>
      {list.map((e, i) => <EvidenceCard key={`${e.atomId}-${e.ref}`} e={e} pages={pages} active={active === e.ref} anchor={list.findIndex((x) => x.ref === e.ref) === i ? `evidence-${runId}-${e.ref}` : undefined} />)}
    </div>
  );
  return (
    <div role="group" aria-label={p.title}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h4 className="min-w-0 break-words font-paper text-[1.3rem] leading-snug">{p.title}</h4>
        <span className="flex flex-wrap gap-1.5">{positions.map((pos) => <Position key={pos} value={pos} />)}</span>
      </div>
      {silent ? (
        <details className="group" open={list.some((e) => e.ref === active) || undefined}>
          <summary className="flex min-h-11 items-center gap-1.5 text-[15px] text-muted">Closest passages, none of which decides it<ChevronDown className="size-4 transition-transform duration-200 group-open:rotate-180" aria-hidden /></summary>
          {cards}
        </details>
      ) : cards}
    </div>
  );
}

/** Bearing passages only (supports / contradicts / qualifies); if a paper has none, show its two best passages. */
function bearingFirst(list: EvidenceView[]) {
  const bearing = list.filter((e) => e.stance !== "NEUTRAL");
  return bearing.length ? bearing : list.slice(0, 2);
}

function EvidenceCard({ e, active, anchor, pages }: { e: EvidenceView; active: boolean; anchor?: string; pages?: number | null }) {
  const st = STANCE[e.stance];
  return (
    <article id={anchor} className="ev" data-kind={evidenceKind(e.modality).kind} data-on={active}>
      <header>
        <span className="eid" data-on={active}>{e.ref}</span>
        <Badge tone={st.tone}>{st.label}</Badge>
        <span className="ev-page">{pageLabel(e.pageStart, e.pageEnd)}</span>
      </header>
      {e.section && <p className="ev-section">{e.section}</p>}
      {e.quote && <blockquote className="ev-body text-lg"><span className="hl">{e.quote}</span></blockquote>}
      <p className={cn("ev-body line-clamp-6 whitespace-pre-line", e.quote && "ev-around")}>{e.text}</p>
      {active && <PageLocator page={e.pageStart} to={e.pageEnd} pages={pages} />}
      <footer>
        <EvidenceType type={e.modality} />
        {e.numbers.length > 0 && <span>Values: {e.numbers.join(", ")}</span>}
        <PageLink documentId={e.documentId} page={e.pageStart} title={e.documentTitle} />
      </footer>
    </article>
  );
}

function WhyPanel({ view }: { view: VerifyClaimView }) {
  const w = view.why;
  const total = Object.values(w.timings).reduce((a, b) => a + b, 0);
  return (
    <details className="group why">
      <summary>Why this verdict? <span>Technical details</span><ChevronDown className="size-4 transition-transform duration-200 group-open:rotate-180" aria-hidden /></summary>
      <div className="space-y-1.5 break-words pb-5 font-mono text-[13px] text-muted">
        <p>decomposition: {w.decomposition}</p>
        <p>stance model: {w.stanceModel}{w.providers.length ? ` · provider/model: ${w.providers.join(", ")}` : ""}{w.fallbackAssessments ? ` · fallback-model assessments: ${w.fallbackAssessments}` : ""}</p>
        <p>claim reranker: {w.reranker}</p>
        {w.atoms.map((a) => (
          <p key={a.atomId}>
            {a.atomId.split("#").pop()}: retrieval={a.retrievalMode}{a.denseStatus && a.denseStatus !== "ok" ? ` (dense ${a.denseStatus})` : ""} candidates={a.candidates} kept={a.kept} duplicates removed={a.duplicatesRemoved} · embedding calls={a.embeddingCalls} (cache hits {a.embeddingCacheHits}) · rerank={a.rerank}{a.degraded ? ` · unavailable assessments=${a.degraded}` : ""}{a.contractViolations ? ` · rejected stance outputs=${a.contractViolations}` : ""}
            {Object.keys(a.retrievalTimings).length > 0 && ` · retrieval steps: ${Object.entries(a.retrievalTimings).map(([k, v]) => `${k.replace(/_ms$/, "")} ${v} ms`).join(", ")}`}
          </p>
        ))}
        <p>provenance: {w.provenanceRejected ? `${w.provenanceRejected} atom(s) had evidence rejected for missing provenance` : "all evidence carries paper/page provenance"}</p>
        <p>numeric check: {view.numericChecks.length ? view.numericChecks.map((c) => `${c.ref} ${c.agrees ? "agrees" : c.conflict ? `CONFLICT (rules: ${c.rules.toLowerCase()}, reader: ${c.classifier.toLowerCase()})` : `rules ${c.rules.toLowerCase()} where the reader did not decide`}`).join(", ") : "no decisive number comparison"} (audit only — tolerance policy not decided)</p>
        <p>latency: {Object.entries(w.timings).map(([k, v]) => `${k} ${v} ms`).join(" · ")}{total ? ` · total ≈ ${total} ms` : ""}</p>
        <p>config: {w.config.verdictConfigVersion} · tolerance: {w.config.tolerancePolicy}</p>
        {w.warnings.length > 0 && <p className="text-warning">warnings: {w.warnings.join(" | ")}</p>}
      </div>
    </details>
  );
}
