"use client";

import Link from "next/link";
import { Fragment, useEffect, useRef, useState, useTransition } from "react";
import { AlertTriangle, ChevronDown, CloudOff, Loader2 } from "lucide-react";
import { Connector } from "@/components/connector";
import { QuestionExamples } from "@/components/app/examples";
import { ChatLessons } from "@/components/app/lessons/chat-lessons";
import { backTo } from "@/components/app/lessons/parts";
import { PageLocator } from "@/components/app/page-locator";
import { evidenceKind, EvidenceType } from "@/components/app/evidence-type";
import { Composer, pageLabel, PageLink, ResultSkeleton, reveal, scopeText, type ScopeProject } from "@/components/app/scope-picker";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label, Textarea } from "@/components/ui/input";
import { plural } from "@/lib/document-view";
import { OPENERS, type Guide } from "@/lib/guide-types";
import { takeDraft } from "@/lib/draft";
import { cn } from "@/lib/utils";
import { askResearchQuestion, type AskResponse } from "../actions";

export type ChatProject = ScopeProject;
type Turn = { id: number; question: string; scope: string; response?: AskResponse };

export function ResearchChat({ projects, initialProjectId, initialPaperId, guides }: { projects: ChatProject[]; initialProjectId: string; initialPaperId?: string; guides: Record<string, Guide> }) {
  const [projectId, setProjectId] = useState(initialProjectId);
  const [selectedDocs, setSelectedDocs] = useState<string[]>(initialPaperId ? [initialPaperId] : []);
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [pending, start] = useTransition();
  const project = projects.find((p) => p.id === projectId)!;
  const pages = new Map(projects.flatMap((p) => p.documents.map((d) => [d.id, d.pages] as const)));

  // A question written on the dashboard arrives here, still unsent.
  useEffect(() => {
    const t = window.setTimeout(() => {
      const draft = takeDraft("chat");
      if (draft) setQuestion(draft);
    }, 0);
    return () => clearTimeout(t);
  }, []);

  function submit() {
    const q = question.trim();
    if (q.length < 3 || pending) return;
    const id = Date.now();
    const scope = scopeText(selectedDocs.length, project);
    setTurns((t) => [{ id, question: q, scope }, ...t]);
    setQuestion("");
    start(async () => {
      const response = await askResearchQuestion({ projectId, documentIds: selectedDocs, question: q });
      setTurns((t) => t.map((x) => (x.id === id ? { ...x, response } : x)));
    });
  }

  return (
    <div>
      <Composer
        id="project"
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
          <Label htmlFor="question">Your question</Label>
          <Textarea
            id="question"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                submit();
              }
            }}
            maxLength={1000}
            rows={2}
            placeholder="What do I want to find out?"
            aria-describedby="question-hint"
            className="well composer-field"
          />
          <div className="composer-foot">
            <p id="question-hint"><span className="hidden sm:inline">Enter to ask, Shift and Enter for a new line. </span>Answers come only from these papers.</p>
            <Button type="submit" size="lg" disabled={pending || question.trim().length < 3} className="w-full sm:w-auto">
              {pending && <Loader2 className="size-4 animate-spin" aria-hidden />}
              {pending ? "Reading your papers…" : "Ask"}
            </Button>
          </div>
        </form>
      </Composer>

      <p role="status" className="sr-only">{announcement(turns[0])}</p>

      {turns.length === 0 && (
        <>
          <QuestionExamples guide={guides[projectId]} onPick={(q) => { setQuestion(q); backTo("question"); }} />
          <ChatLessons examples={[...(guides[projectId]?.questions.slice(0, 2).map((q) => q.question) ?? []), ...(guides[projectId]?.absent ? [guides[projectId].absent] : []), ...(guides[projectId]?.questions.length ? [] : OPENERS)]} onPick={setQuestion} />
        </>
      )}
      <div className={cn("grid grid-cols-1 gap-10", turns.length > 0 && "mt-10")}>
        {turns.map((t) => <TurnView key={t.id} turn={t} pages={pages} />)}
      </div>
    </div>
  );
}

/** Spoken once per change: that work started, then what came back. The answer itself is read in place. */
function announcement(turn?: Turn) {
  if (!turn) return "";
  const r = turn.response;
  if (!r) return "Searching your papers.";
  if (!r.ok) return `The question could not be answered. ${r.message}`;
  if (r.result.status === "answered") return `Answer ready, with ${r.result.citations.length} cited passage(s). ${r.result.answer}`;
  return r.result.answer;
}

type Pages = Map<string, number | null>;

function TurnView({ turn, pages }: { turn: Turn; pages: Pages }) {
  const [picked, setPicked] = useState<string | null>(null);
  const r = turn.response;
  // The first citation is connected from the start, so the link between statement and page is never hidden.
  const active = picked ?? (r?.ok && r.result.status === "answered" ? (r.result.citations[0]?.evidenceId ?? null) : null);
  const cite = (id: string) => {
    setPicked(id);
    reveal(`${turn.id}-${id}`);
  };
  return (
    <article className="result" aria-busy={!r}>
      <header>
        <h2>{turn.question}</h2>
        {r?.ok ? <Found result={r.result} scope={turn.scope} /> : <p className="found">{r ? "Asked of" : "Searching"} {turn.scope}</p>}
      </header>
      {!r ? (
        <ResultSkeleton kind="answer" text="First the passages that fit your question, then an answer written from them. This can take a few seconds." />
      ) : !r.ok ? (
        <p className="flex items-start gap-2.5 px-5 py-7 text-base text-danger sm:px-7"><AlertTriangle className="mt-1 size-4 shrink-0" aria-hidden />{r.message}</p>
      ) : (
        <Outcome result={r.result} scope={turn.scope} active={active} cite={cite} turnId={turn.id} pages={pages} />
      )}
    </article>
  );
}

type AskOk = Extract<AskResponse, { ok: true }>["result"];

/** What the search really did, in its own numbers. */
function Found({ result: r, scope }: { result: AskOk; scope: string }) {
  const steps = [`Searched ${scope}`];
  if (r.debug.fused.length) steps.push(`${plural(r.debug.fused.length, "passage")} considered`);
  if (r.evidence.length) steps.push(`${r.evidence.length} kept`);
  if (r.status === "answered") steps.push(`${r.citations.length} cited`);
  return <ol className="found">{steps.map((s) => <li key={s}>{s}</li>)}</ol>;
}

function Outcome({ result: r, scope, active, cite, turnId, pages }: { result: AskOk; scope: string; active: string | null; cite: (id: string) => void; turnId: number; pages: Pages }) {
  const split = useRef<HTMLDivElement>(null);
  const answered = r.status === "answered";
  const citedIds = new Set(r.citations.map((c) => c.evidenceId));
  const cited = r.evidence.filter((e) => citedIds.has(e.evidenceId));
  const rest = r.evidence.filter((e) => !citedIds.has(e.evidenceId));
  const card = (e: Evidence) => <EvidenceCard key={e.evidenceId} e={e} answer={r.answer} active={active === e.evidenceId} id={`${turnId}-${e.evidenceId}`} pages={pages.get(e.documentId)} onPick={cite} />;
  return (
    <>
      <div ref={split} className={cn("answer-split", answered && cited.length > 0 && "has-evidence")}>
        <div role="group" className="answer-side" aria-label={answered ? "Answer" : "Result"}>
          {answered ? (
            <div className="lg:sticky lg:top-8">
              <h3 className="text-[15px] font-medium text-muted">Answer</h3>
              <AnswerText text={r.answer} citations={r.citations} active={active} onCite={cite} />
              {cited.length > 0 && (
                <ul className="sources" aria-label="Sources">
                  {r.citations.map((c) => (
                    <li key={c.evidenceId}>
                      <button type="button" data-on={active === c.evidenceId} aria-pressed={active === c.evidenceId} onClick={() => cite(c.evidenceId)}>
                        <span className="eid" data-on={active === c.evidenceId}>{c.evidenceId}</span><span className="min-w-0 break-words">{c.label}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <Badge tone={r.sufficiency === "SUFFICIENT" ? "success" : "warning"} className="mt-5 h-auto whitespace-normal py-1">
                {r.sufficiency === "SUFFICIENT" ? "Evidence is sufficient" : "Evidence is partial, some details may be missing"}
              </Badge>
            </div>
          ) : (
            <Abstention result={r} scope={scope} />
          )}
        </div>
        {cited.length > 0 && (
          <div role="group" className="evidence-side" aria-label="Cited evidence">
            <h3 className="text-[15px] font-medium">The evidence behind it</h3>
            <div className="mt-3 grid grid-cols-1 gap-5">{cited.map(card)}</div>
          </div>
        )}
        {answered && active && citedIds.has(active) && <Connector root={split} from='.sources [data-on="true"]' to='.evidence-side [data-anchor="on"]' drawKey={active} className="thread" />}
      </div>
      {rest.length > 0 && (
        <details className="group border-t border-border" open={rest.some((e) => e.evidenceId === active) || undefined}>
          <summary className="flex min-h-12 items-center gap-1.5 px-5 text-[15px] text-muted sm:px-7">
            {answered ? `${rest.length} more retrieved, not cited` : `The closest passages (${rest.length})`}
            <ChevronDown className="size-4 transition-transform duration-200 group-open:rotate-180" aria-hidden />
          </summary>
          <div className="grid grid-cols-1 gap-4 bg-surface-muted px-5 py-6 sm:px-7 lg:grid-cols-2">{rest.map(card)}</div>
        </details>
      )}
      <WhyAnswer result={r} />
    </>
  );
}

/** No answer is a real result: it says what was searched, shows what was closest and offers a next step. */
function Abstention({ result: r, scope }: { result: AskOk; scope: string }) {
  if (r.status === "unavailable") {
    return (
      <div className="flex max-w-[66ch] items-start gap-4">
        <CloudOff className="mt-1.5 size-7 shrink-0 text-muted" aria-hidden />
        <div>
          <h3 className="font-serif text-[1.8rem] leading-tight tracking-[-0.015em]">No answer was generated.</h3>
          <p className="mt-2 text-lg">{r.answer}</p>
          <p className="mt-3 text-[15px] text-muted">Nothing is claimed.{r.evidence.length > 0 && " The passages that were found are below."} You can try again shortly.</p>
        </div>
      </div>
    );
  }
  return (
    <div className="absent">
      <div>
        <h3>The evidence isn’t here.</h3>
        <p className="mt-3 max-w-[56ch] text-lg">{r.answer}</p>
        <p className="mt-3 max-w-[56ch] text-[15px] text-muted">ResearchLens stops here rather than answering from general knowledge.</p>
      </div>
      <dl>
        <div><dt>Searched</dt><dd>{scope.charAt(0).toUpperCase() + scope.slice(1)}{r.debug.fused.length > 0 && `, ${plural(r.debug.fused.length, "passage")} considered`}</dd></div>
        <div><dt>You could</dt><dd>Use the words the paper would use, choose other papers, or <Link href="/documents">add a paper that covers it</Link>.</dd></div>
      </dl>
    </div>
  );
}

function AnswerText({ text, citations, active, onCite }: { text: string; citations: AskOk["citations"]; active: string | null; onCite: (id: string) => void }) {
  const parts = text.split(/(\[E\d+(?:,\s*E\d+)*\])/g);
  const label = new Map(citations.map((c) => [c.evidenceId, c.label]));
  return (
    <div className="mt-2 whitespace-pre-line break-words text-[1.125rem] leading-[1.6]">
      {parts.map((part, i) => {
        const m = /^\[(E\d+(?:,\s*E\d+)*)\]$/.exec(part);
        if (!m) return <Fragment key={i}>{part}</Fragment>;
        return (
          <span key={i} className="whitespace-nowrap">
            {m[1].split(/,\s*/).map((id) => (
              <button key={id} type="button" className="eid mx-0.5" data-on={active === id} onClick={() => onCite(id)} aria-label={`Show evidence ${id}${label.has(id) ? `: ${label.get(id)}` : ""}`}>{id}</button>
            ))}
          </span>
        );
      })}
    </div>
  );
}

const ms = (n?: number) => (n == null ? null : n >= 1000 ? `${(n / 1000).toFixed(1)} s` : `${Math.round(n)} ms`);

/** The steps this question really went through, told from its own trace. A step that did not run is not listed. */
function story(r: AskOk): { name: string; text: string; time?: string | null; bad?: boolean }[] {
  const d = r.debug, t = d.timings, seen = d.fused.length, kept = r.evidence.length;
  const out: { name: string; text: string; time?: string | null; bad?: boolean }[] = [{ name: "Question received", text: d.queryAnalysis ? `Read as a ${d.queryAnalysis.kind} question${d.queryAnalysis.multiPaper ? " that spans several papers" : ""}.` : "Kept inside the project you chose." }];
  out.push({ name: "Project searched", text: seen ? `${plural(seen, "passage")} considered, ${d.denseStatus === "ok" ? "compared by meaning" : "matched by words, because search by meaning was unavailable"}.` : "No passage came close to the question.", time: ms(t.dense_ms ?? t.lexical_ms) });
  if (seen) out.push({ name: "Evidence retrieved", text: `${d.rerankMode === "llm_grader" ? "Each candidate was graded for relevance" : "Search order was used, without grading"}. ${plural(kept, "passage")} kept.`, time: ms(t.rerank_ms) });
  if (kept) {
    const placed = r.evidence.filter((e) => e.pageStart != null).length;
    out.push({ name: "Provenance attached", text: `${placed === kept ? "Every kept passage carries" : `${placed} of ${kept} passages carry`} its paper and page.`, time: ms(t.expand_ms), bad: placed < kept });
  }
  if (r.sufficiency) out.push({ name: "Evidence judged", text: { SUFFICIENT: "Enough to answer.", WEAK: "Only partly enough, and the answer says so.", INSUFFICIENT: "Not enough to answer." }[r.sufficiency], bad: r.sufficiency === "INSUFFICIENT" });
  if (r.status !== "answered") return [...out, { name: "Stopped here", text: r.status === "unavailable" ? "No AI service could write an answer, so none is shown." : "No answer was written.", bad: true }];
  const dropped = d.generation?.droppedSentences ?? 0;
  out.push({ name: "Answer written from the evidence", text: `${d.providers.generate ? `Written by ${d.providers.generate.model}` : "Written only from the kept passages"}.${dropped ? ` ${plural(dropped, "sentence")} without support removed.` : ""}`, time: ms(t.generate_ms) });
  out.push({ name: "Citations checked", text: `${plural(r.citations.length, "citation")} point${r.citations.length === 1 ? "s" : ""} to a real passage.${d.invalidCitations.length ? ` ${d.invalidCitations.length} that did not ${d.invalidCitations.length === 1 ? "was" : "were"} removed.` : ""}` });
  return out;
}

function WhyAnswer({ result }: { result: AskOk }) {
  const steps = story(result);
  return (
    <details className="group why">
      <summary>{result.status === "answered" ? "Why this answer?" : "What happened?"}<span>{plural(steps.length, "step")}</span><ChevronDown className="size-4 transition-transform duration-200 group-open:rotate-180" aria-hidden /></summary>
      <ol className="why-line">{steps.map((x) => <li key={x.name} data-bad={x.bad}><b>{x.name}</b><p>{x.text}</p>{x.time && <span>{x.time}</span>}</li>)}</ol>
      <DebugPanel debug={result.debug} />
    </details>
  );
}

type Debug = Extract<AskResponse, { ok: true }>["result"]["debug"];

function DebugPanel({ debug }: { debug: Debug }) {
  // Production ranking is dense-first (Milestone 4); an RRF score only exists on the lexical fallback path.
  const lexicalFallback = debug.ranking === "lexical-fallback";
  return (
    <details className="why-raw">
      <summary>Technical details</summary>
      <div className="space-y-3 break-words pb-5 font-mono text-[13px] text-muted">
        <p>
          embedding={debug.embeddingModel} dense={debug.denseStatus} rerank={debug.rerankMode} sufficiency={debug.sufficiency ?? "—"} candidates=
          {debug.fused.length} final={debug.final.length}
        </p>
        <p>
          timings: {Object.entries(debug.timings).map(([k, v]) => `${k}=${v}`).join(" ")}
        </p>
        {Object.entries(debug.providers).map(([stage, p]) => (
          <p key={stage}>
            {stage}: {p.provider}/{p.model} fallback={String(p.fallbackUsed)} latency={p.latencyMs}ms
          </p>
        ))}
        {debug.invalidCitations.length > 0 && <p className="text-danger">rejected citations: {debug.invalidCitations.join(", ")}</p>}
        {debug.usage && (
          <p>
            api usage: embedding calls={debug.usage.embeddingCalls} (cache hits {debug.usage.embeddingCacheHits}) · rerank calls={debug.usage.rerankCalls} (cache hits {debug.usage.rerankCacheHits}) · llm requests={debug.usage.llmRequests} (skipped {debug.usage.llmSkipped}{debug.usage.llmShared ? `, shared ${debug.usage.llmShared}` : ""}) · fallbacks={debug.usage.fallbacks}
          </p>
        )}
        {debug.queryAnalysis && (
          <p>
            query type={debug.queryAnalysis.kind}
            {debug.ranking ? ` · ranking=${debug.ranking} (documents scored ${debug.documentsScored ?? 0})` : ""}
            {debug.documentPrior && debug.documentPrior !== "applied" ? ` · document prior: ${debug.documentPrior}${debug.documentsUnscored ? ` (${debug.documentsUnscored} paper(s) without a document vector)` : ""}` : ""}
            {debug.queryAnalysis.multiPaper ? ` · cross-paper (evidence from ${debug.queryAnalysis.evidenceDocuments ?? "?"} paper(s))` : ""}
          </p>
        )}
        {debug.generation?.numericViolations ? <p className="text-danger">sentences dropped for unsupported numbers: {debug.generation.numericViolations}</p> : null}
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Ranked passages">
          <table className="w-full text-left">
            <thead>
              <tr className="text-subtle">
                <th scope="col" className="pr-3">rank</th>{lexicalFallback && <th scope="col" className="pr-3">rrf</th>}<th scope="col" className="pr-3">dense</th><th scope="col" className="pr-3">lexical</th><th scope="col" className="pr-3">grade</th><th scope="col" className="pr-3">page</th><th scope="col">section</th>
              </tr>
            </thead>
            <tbody>
              {debug.fused.slice(0, 20).map((f) => (
                <tr key={f.chunkId} className={debug.final.some((x) => x.chunkId === f.chunkId) ? "text-foreground" : ""}>
                  <td className="pr-3">{f.fusedRank}</td>
                  {lexicalFallback && <td className="pr-3">{f.rrf}</td>}
                  <td className="pr-3">{f.denseRank ? `#${f.denseRank} (${debug.dense.find((d) => d.chunkId === f.chunkId)?.similarity})` : "—"}</td>
                  <td className="pr-3">{f.lexicalRank ? `#${f.lexicalRank}` : "—"}</td>
                  <td className="pr-3">{f.grade ?? "—"}</td>
                  <td className="pr-3">{f.page ?? "—"}</td>
                  <td className="truncate">{f.section ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </details>
  );
}

type Evidence = AskOk["evidence"][number];

function EvidenceCard({ e, answer, active, id, pages, onPick }: { e: Evidence; answer: string; active: boolean; id: string; pages?: number | null; onPick: (id: string) => void }) {
  const { kind } = evidenceKind(e.contentType);
  const recognised = kind === "scan" || kind === "note";
  return (
    <article id={id} className="ev" data-kind={kind} data-on={active}>
      <span className="ev-anchor" data-anchor={active ? "on" : undefined} aria-hidden />
      <header>
        <button type="button" className="eid" data-on={active} aria-pressed={active} aria-label={`Select evidence ${e.evidenceId}`} onClick={() => onPick(e.evidenceId)}>{e.evidenceId}</button>
        <h4>{e.documentTitle}</h4>
        <span className="ev-page">{pageLabel(e.pageStart, e.pageEnd)}</span>
      </header>
      {e.section && <p className="ev-section">{e.section}</p>}
      <div className="ev-body"><EvidenceBody e={e} answer={answer} /></div>
      {recognised && <p className="ev-warn">Read from an image{e.confidence != null && ` with ${Math.round(e.confidence * 100)}% confidence`}, so it may contain mistakes.</p>}
      {active && <PageLocator page={e.pageStart} to={e.pageEnd} pages={pages} />}
      <footer>
        <EvidenceType type={e.contentType} />
        {e.role === "context" && <span>Surrounding context</span>}
        {e.grade != null && <span>Relevance {e.grade} of 3</span>}
        <PageLink documentId={e.documentId} page={e.pageStart} title={e.documentTitle} />
      </footer>
    </article>
  );
}

/** Numbers that appear in the answer, used to highlight the table cells the answer relies on. */
function answerNumbers(answer: string) {
  return new Set((answer.match(/\d+(?:\.\d+)?/g) ?? []).filter((n) => n.length > 1 || n.includes(".")));
}

function EvidenceBody({ e, answer }: { e: Evidence; answer: string }) {
  const s = e.structured as { rows?: string[][]; headerRows?: number; caption?: string | null } | null | undefined;
  if (e.contentType === "table" && s?.rows?.length) {
    const nums = answerNumbers(answer);
    const header = Math.max(0, Math.min(s.headerRows ?? 1, s.rows.length - 1));
    return (
      <div>
        {s.caption && <p className="mb-2 text-[15px]">{s.caption}</p>}
        <div className="max-h-72 overflow-auto border-y-[1.5px] border-walnut" tabIndex={0} role="region" aria-label={s.caption ?? "Table"}>
          <table className="w-full text-[15px]">
            <tbody>
              {s.rows.slice(0, 40).map((row, i) => (
                <tr key={i} className={i < header ? "font-semibold" : "border-t border-border"}>
                  {row.map((cell, j) => {
                    const hit = i >= header && [...(cell.match(/\d+(?:\.\d+)?/g) ?? [])].some((n) => nums.has(n));
                    return (
                      <td key={j} className={cn("px-2 py-1 align-top", hit && "bg-accent-soft font-semibold text-accent-ink")}>
                        {cell}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }
  if (e.contentType === "figure" && e.hasAsset) {
    return (
      <div className="space-y-2">
        {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL via owner-checked route */}
        <img src={`/documents/${e.documentId}/asset?chunk=${e.chunkId}`} alt={e.content.slice(0, 120)} className="max-h-72 border border-border bg-white" loading="lazy" />
        <p>{e.content}</p>
      </div>
    );
  }
  return <p className="whitespace-pre-line break-words">{e.content}</p>;
}
