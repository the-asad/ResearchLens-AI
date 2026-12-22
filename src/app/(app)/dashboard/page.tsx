import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { AlertCircle, ArrowRight, FileUp, FolderKanban, MessageSquareQuote, ShieldCheck } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { getWorkspace, latestProject, type WorkspaceProject } from "@/lib/workspace";
import { getEvidenceMaps, getGuides } from "@/lib/guide";
import { ILLUSTRATION, pageText, pageWord, type Guide, type MapData } from "@/lib/guide-types";
import { EvidenceMap } from "@/components/app/evidence-map";
import { EvidenceGlyph } from "@/components/app/evidence-type";
import { LoadError } from "@/components/app/load-error";
import { PaperToEvidence } from "@/components/app/paper-to-evidence";
import { Scenes } from "@/components/app/scenes";
import { PaperThumb } from "@/components/app/stages";
import { StatusBadge } from "@/components/app/status-badge";
import { buttonClasses } from "@/components/ui/button";
import { Loading, Skeleton } from "@/components/ui/skeleton";
import { evidenceMix, passageCount, plural } from "@/lib/document-view";
import { formatDate } from "@/lib/utils";
import { Abilities } from "./abilities";
import { AskBoard } from "./ask-board";
import { HowItAnswers } from "./how-it-answers";
import { TryDesk } from "./try-desk";

export const metadata: Metadata = { title: "Dashboard" };

export default function DashboardPage() {
  return <Suspense fallback={<DeskSkeleton />}><Desk /></Suspense>;
}

function DeskSkeleton() {
  return (
    <Loading label="Loading your workspace">
      <div className="slab hero hero-wait" aria-hidden>
        <div><Skeleton className="h-10 w-3/5" /><Skeleton className="mt-3 h-12 w-4/5" /><Skeleton className="mt-6 h-5 w-2/3" /><Skeleton className="mt-8 h-12 w-72 max-w-full" /></div>
        <div className="paper grid h-60 content-start gap-3 p-6">{[55, 100, 92, 100, 68].map((w, i) => <Skeleton key={i} className="h-2.5 rounded-none" />)}</div>
      </div>
      <Skeleton className="mt-16 h-9 w-64" />
      <div className="mt-6 grid gap-3">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-14" />)}</div>
    </Loading>
  );
}

/** Everything here is read from stored records (RLS-scoped). There is no activity log, so none is implied. */
async function Desk() {
  await requireUser();
  const data = await getWorkspace();
  if (!data) return <><h1 className="page-title mb-8">Your research desk</h1><LoadError what="Your workspace" href="/dashboard" /></>;
  const latest = latestProject(data);
  if (!latest || latest.documents.length === 0) return <FirstSteps project={latest} />;

  const [guides, maps] = await Promise.all([getGuides(), getEvidenceMaps()]);
  // Asking and verifying need something searchable: the latest folder if it has it, otherwise the first that does.
  const askable = [latest, ...data].find((p) => p.documents.some((d) => d.status === "ready"));
  const guide = askable ? guides[askable.id] : undefined;
  const demo = guide?.demo ?? ILLUSTRATION;
  return (
    <>
      <Hero project={latest} guide={guides[latest.id]} />
      {askable && <AskBoard projectId={askable.id} projectName={askable.name} questions={guide?.questions ?? []} />}
      <HowItAnswers demo={demo} />
      <Papers data={data} latest={latest} maps={maps} />
      <Abilities demo={demo} projectId={askable?.id} />
      {askable && <TryDesk projectId={askable.id} projectName={askable.name} questions={guide?.questions.map((q) => q.question) ?? []} claims={guide?.claims ?? []} />}
      <Scenes />
    </>
  );
}

const sum = (docs: WorkspaceProject["documents"]) => {
  const ready = docs.filter((d) => d.status === "ready");
  return { ready, pages: ready.reduce((n, d) => n + (d.page_count ?? 0), 0), passages: ready.reduce((n, d) => n + passageCount(d.processing_metadata), 0) };
};

function Hero({ project: p, guide }: { project: WorkspaceProject; guide?: Guide }) {
  const { ready, pages, passages } = sum(p.documents);
  const top = ready[0] ?? p.documents[0];
  const mark = guide?.questions.find((q) => q.passage.quote.includes("h = 8"))?.passage ?? guide?.questions[0]?.passage;
  return (
    <section className="slab hero" aria-labelledby="desk-title">
      <div className="hero-words">
        <h1 id="desk-title"><span>Continue your research</span> {p.name}</h1>
        <p className="hero-facts">
          {ready.length ? <><b>{ready.length}</b> indexed {ready.length === 1 ? "paper" : "papers"}, <b>{pages}</b> {pages === 1 ? "page" : "pages"} and <b>{passages}</b> evidence {passages === 1 ? "passage" : "passages"} to search.</> : <>{plural(p.documents.length, "document")} added. Nothing is indexed yet, so there is nothing to search.</>}
        </p>
        <div className="hero-actions">
          {ready.length > 0 && <Link href={`/chat?project=${p.id}`} className={buttonClasses("primary", "lg")}>Ask your papers<ArrowRight className="size-4" aria-hidden /></Link>}
          {ready.length > 0 && <Link href={`/verify?project=${p.id}`} className={buttonClasses("secondary", "lg")}>Verify a claim</Link>}
          {ready.length === 0 && <Link href={`/documents?project=${p.id}`} className={buttonClasses("primary", "lg")}>Review its documents<ArrowRight className="size-4" aria-hidden /></Link>}
        </div>
        <p className="hero-links"><Link href={`/documents?project=${p.id}`} className="text-link">Add documents</Link><Link href="/projects" className="text-link">Open project</Link></p>
      </div>
      <Link href={`/documents?project=${p.id}`} className="desk-object">
        <span className="sr-only">Papers in {p.name}</span>
        <span className="paper do-under do-u2" aria-hidden /><span className="paper do-under do-u1" aria-hidden />
        <span className="paper do-top" aria-hidden>
          <span className="do-title">{top.title ?? top.original_filename}</span>
          <span className="do-lines" aria-hidden><i /><i /><i style={{ width: "72%" }} /></span>
          {mark ? <span className="do-quote"><span className="hl">{mark.quote}</span></span> : <span className="do-lines" aria-hidden><i data-mark /></span>}
          <span className="do-lines" aria-hidden><i /><i /><i /><i style={{ width: "54%" }} /></span>
          {mark && <span className="do-folio">{pageText(mark)}</span>}
        </span>
        {mark && <><svg className="do-thread" viewBox="0 0 80 120" fill="none" aria-hidden><path pathLength="1" d="M0 12h26c14 0 14 90 28 90h26" /></svg>
          <span className="do-cite" aria-hidden><span className="eid" data-on="true">E1</span><span>{pageWord(mark)}</span></span></>}
      </Link>
    </section>
  );
}

/** The library as objects: the newest searchable paper opened into its evidence, then everything else. */
function Papers({ data, latest, maps }: { data: WorkspaceProject[]; latest: WorkspaceProject; maps: Record<string, MapData> }) {
  const newest = (a: { created_at: string }, b: { created_at: string }) => b.created_at.localeCompare(a.created_at);
  const all = data.flatMap((p) => p.documents.map((d) => ({ ...d, project: p }))).sort(newest);
  const main = all.find((d) => d.project.id === latest.id && d.status === "ready") ?? all.find((d) => d.status === "ready");
  const rest = all.filter((d) => d.id !== main?.id).slice(0, 4);
  const waiting = all.filter((d) => d.status !== "ready" && d.status !== "failed").length;
  const failed = all.filter((d) => d.status === "failed").length;
  const mix = main ? evidenceMix(main.processing_metadata) : [];
  return (
    <section className="desk-section" aria-labelledby="papers-title">
      <div className="desk-head">
        <div><h2 id="papers-title" className="desk-title">Your papers, as evidence</h2><p>{main ? "Each slip is a stored passage, standing on the page it came from." : "Nothing is indexed yet."}</p></div>
        <Link href="/documents" className={buttonClasses("secondary", "sm")}>All documents</Link>
      </div>
      {main && (
        <article className="slab object" data-scene>
          <div className="object-head">
            <div className="min-w-0">
              <h3>{main.title ?? main.original_filename}</h3>
              <p>{main.page_count != null && `${plural(main.page_count, "page")}, `}{plural(passageCount(main.processing_metadata), "evidence passage")}. In {main.project.name}.</p>
            </div>
            <StatusBadge status={main.status} />
          </div>
          {maps[main.id] && <EvidenceMap documentId={main.id} title={main.title ?? main.original_filename} map={maps[main.id]} />}
          <div className="object-foot">
            {mix.length > 0 && <ul className="type-key" aria-label="What it contains">{mix.map((m) => <li key={m.type} data-type={m.type}><EvidenceGlyph type={m.type} />{m.label}</li>)}</ul>}
            <Link href={`/documents?project=${main.project.id}`} className="text-link">Open this document</Link>
          </div>
        </article>
      )}
      {(waiting > 0 || failed > 0) && <p className="object-note">{failed > 0 && <AlertCircle className="size-4 text-danger" aria-hidden />}{[waiting > 0 && `${plural(waiting, "document")} not indexed yet`, failed > 0 && `${plural(failed, "document")} failed`].filter(Boolean).join(", ")}. <Link href="/documents" className="text-link">Review in Documents</Link></p>}
      {rest.length > 0 && (
        <ul className="rows mt-4" aria-label="Other documents">
          {rest.map((d) => (
            <li key={d.id}>
              <Link href={`/documents?project=${d.project.id}`} className="paper-row">
                <PaperThumb note={d.kind === "note"} />
                <span className="min-w-0 flex-1"><span className="block truncate font-paper text-[1.15rem]" title={d.title ?? d.original_filename}>{d.title ?? d.original_filename}</span><span className="block text-sm text-muted">{d.project.name}, added {formatDate(d.created_at)}</span></span>
                <StatusBadge status={d.status} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** New accounts: the real order of work, with only the next step active, beside a picture of what it makes. */
function FirstSteps({ project }: { project?: WorkspaceProject }) {
  const step = project ? 1 : 0;
  const steps = [
    { icon: FolderKanban, title: "Create a project", text: "A folder for one research question. Searches stay inside it.", href: "/projects", cta: "Create a project" },
    { icon: FileUp, title: "Add papers", text: "PDFs or photos of notes, read into passages that keep their page.", href: project ? `/documents?project=${project.id}` : "/documents", cta: "Add papers" },
    { icon: MessageSquareQuote, title: "Ask a question", text: "Cited answers, or a plain statement that the evidence is not there.", href: "", cta: "" },
    { icon: ShieldCheck, title: "Verify a claim", text: "One position per paper, then a verdict.", href: "", cta: "" },
  ];
  return (
    <>
      <section aria-labelledby="first-title" className="slab hero hero-first">
        <div className="hero-words">
          <h1 id="first-title">{step === 0 ? "Create your first research workspace" : "Add a paper to start building evidence"}</h1>
          <p className="hero-facts">{step === 0 ? "A project keeps one question and its papers together. Everything you ask later is answered from inside it." : `${project!.name} is ready. Add a PDF or a photo of your notes, and it is read into passages you can ask about.`}</p>
          <div className="hero-actions"><Link href={steps[step].href} className={buttonClasses("primary", "lg")}>{steps[step].cta}<ArrowRight className="size-4" aria-hidden /></Link></div>
        </div>
        <PaperToEvidence />
      </section>
      <ol className="first-steps" aria-label="What happens next">
        {steps.map((s, i) => <li key={s.title} aria-current={i === step ? "step" : undefined} data-done={i < step}><s.icon className="size-5" aria-hidden /><span><b>{s.title}{i < step && " (done)"}</b>{s.text}</span></li>)}
      </ol>
      <HowItAnswers demo={ILLUSTRATION} />
      <Abilities demo={ILLUSTRATION} />
      <Scenes />
    </>
  );
}
