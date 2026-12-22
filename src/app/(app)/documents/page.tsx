import { LoadError } from "@/components/app/load-error";
import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { ExternalLink } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { uuid } from "@/lib/validation";
import { PageHeader } from "@/components/app/page-header";
import { Loading, Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/app/empty-state";
import { EvidenceGlyph } from "@/components/app/evidence-type";
import { PaperToEvidence } from "@/components/app/paper-to-evidence";
import { Stages } from "@/components/app/stages";
import { EvidenceMap } from "@/components/app/evidence-map";
import { Scenes } from "@/components/app/scenes";
import { StatusBadge } from "@/components/app/status-badge";
import { ConfirmSubmit } from "@/components/app/confirm-submit";
import { buttonClasses } from "@/components/ui/button";
import { documentStages, evidenceMix, isUploadVerified, passageCount, plural } from "@/lib/document-view";
import { getEvidenceMaps } from "@/lib/guide";
import type { MapData } from "@/lib/guide-types";
import type { DocumentKind, DocumentStatus, Json } from "@/lib/database.types";
import { formatBytes, formatDate } from "@/lib/utils";
import { deleteDocument } from "../actions";
import { Uploader } from "./uploader";
import { ProcessButton } from "./process-button";

export const metadata: Metadata = { title: "Documents" };

export default function DocumentsPage({ searchParams }: PageProps<"/documents">) {
  return (
    <>
      <PageHeader title="Documents" description="Add papers and photos of notes to a project. Once indexed, they are the evidence for Research Chat and Verify Claim." />
      <Suspense fallback={<DocumentsSkeleton />}>
        <DocumentsWorkspace searchParams={searchParams} />
      </Suspense>
    </>
  );
}

/** The order a document is understood in: its sheet, what it is, then its evidence. */
function DocumentsSkeleton() {
  return (
    <Loading label="Loading your documents">
      <Skeleton className="h-12 w-72 max-w-full rounded-2xl" />
      <div className="docs" aria-hidden>
        <div className="slab doc"><div className="paper doc-sheet">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="mb-2.5 h-1 rounded-none" />)}</div><div><Skeleton className="h-7 w-2/3" /><Skeleton className="mt-3 h-4 w-1/2" /><div className="mt-8 flex items-end gap-2">{[2, 5, 4, 6, 3, 5, 7, 4].map((n, i) => <Skeleton key={i} className="flex-1 rounded-sm" style={{ height: n * 12 }} />)}</div></div></div>
        <Skeleton className="h-72 rounded-[20px]" />
      </div>
    </Loading>
  );
}

async function DocumentsWorkspace({ searchParams }: { searchParams: PageProps<"/documents">["searchParams"] }) {
  await requireUser();
  const supabase = await createClient();
  const params = await searchParams;
  const requested = typeof params.project === "string" && uuid.safeParse(params.project).success ? params.project : null;

  const { data: projects, error } = await supabase
    .from("projects")
    .select("id, name")
    .order("created_at", { ascending: false });
  if (error) return <LoadError what="Your projects" href="/documents" />;

  if (projects.length === 0) {
    return (
      <EmptyState
        title="Papers live in a project."
        description="A project keeps a question and its papers together, so a search never wanders outside them. Create one, then add papers here."
        action={
          <Link href="/projects" className={buttonClasses("primary")}>
            Create a project
          </Link>
        }
      />
    );
  }

  const active = projects.find((p) => p.id === requested) ?? projects[0];

  const { data: docs, error: docsError } = await supabase
    .from("documents")
    .select("id, original_filename, title, kind, status, file_size_bytes, error_message, page_count, processing_metadata, created_at")
    .eq("project_id", active.id)
    .order("created_at", { ascending: false });

  const maps = await getEvidenceMaps();

  return (
    <div>
      {/* One search never leaves one project, so the project is chosen before anything else. */}
      <nav aria-label="Projects" className="tabs">
        <ul>
          {projects.map((p) => (
            <li key={p.id}>
              <Link href={`/documents?project=${p.id}`} aria-current={p.id === active.id ? "page" : undefined} title={p.name}><span>{p.name}</span></Link>
            </li>
          ))}
        </ul>
      </nav>
      <div className="docs">
        <section aria-labelledby="add-title" className="slab add-paper">
          <h2 id="add-title" className="section-title break-words">Add to {active.name}</h2>
          <Uploader projectId={active.id} />
          <p className="mt-4 text-sm text-muted">Text is indexed first. Tables, figure captions and scanned pages follow in the background. The figures themselves are not interpreted.</p>
        </section>

        <section aria-labelledby="papers-title" className="min-w-0">
          <h2 id="papers-title" className="section-title mb-4">{docs?.length ? `${plural(docs.length, "document")} in this project` : "In this project"}</h2>
          {docsError ? (
            <p role="alert" className="text-base text-danger">Could not load documents. Reload the page to try again.</p>
          ) : docs.length === 0 ? (
            <EmptyState level="h3" title="Add a paper to start building evidence." description="A PDF or a photo of your notes is read into passages, and each one keeps the page it came from." picture={<PaperToEvidence />} />
          ) : (
            <ul className="grid grid-cols-1 gap-5">{docs.map((d) => <DocumentCard key={d.id} doc={d} projectId={active.id} map={maps[d.id]} />)}</ul>
          )}
        </section>
      </div>
      <Scenes />
    </div>
  );
}

type Doc = {
  id: string; original_filename: string; title: string | null; kind: DocumentKind; status: DocumentStatus; file_size_bytes: number;
  error_message: string | null; page_count: number | null; processing_metadata: Json; created_at: string;
};

/** A paper and what it became: the sheet on the left, its passages standing on their pages on the right. */
function DocumentCard({ doc: d, projectId, map }: { doc: Doc; projectId: string; map?: MapData }) {
  const title = d.title ?? d.original_filename;
  const ready = d.status === "ready";
  const mix = ready ? evidenceMix(d.processing_metadata) : [];
  const passages = passageCount(d.processing_metadata);
  const scoped = `project=${projectId}&paper=${d.id}`;
  return (
    <li className="slab doc" data-scene data-status={d.status}>
      <div className="paper doc-sheet" data-note={d.kind === "note"} aria-hidden>
        <b>{title}</b>{[100, 92, 100, 78, 100, 88, 54].map((w, i) => <i key={i} data-mark={ready && (i === 2 || i === 5)} style={{ width: `${w}%` }} />)}
      </div>
      <div className="min-w-0">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <h3>{title}</h3>
          <StatusBadge status={d.status} />
        </div>
        <p className="doc-facts">
          {ready ? <>{d.page_count != null && <><b>{d.page_count}</b> {d.page_count === 1 ? "page" : "pages"}, </>}<b>{passages}</b> evidence {passages === 1 ? "passage" : "passages"}</> : d.kind === "note" ? "Research note" : "PDF paper"}
        </p>
        {map && <EvidenceMap documentId={d.id} title={title} map={map} />}
        {mix.length > 0 && <ul className="type-key mt-3" aria-label="Types of evidence">{mix.map((m) => <li key={m.type} data-type={m.type}><EvidenceGlyph type={m.type} />{m.label}</li>)}</ul>}
        <Stages className="mt-5" stages={documentStages(d)} />
        {d.status === "failed" && d.error_message && <p className="mt-3 text-[15px] text-danger">{d.error_message}</p>}
        {(d.status === "processing" || d.status === "uploaded") && (
          <p className="mt-3 text-[15px] text-muted">{d.status === "processing" ? "Indexing is in progress. Reload this page to see the latest state." : "Stored but not searchable yet. Choose Process to index it."}</p>
        )}
        <div className="doc-actions">
          {ready && <Link href={`/chat?${scoped}`} className={buttonClasses("primary", "sm")}>Ask this paper<span className="sr-only">: {title}</span></Link>}
          {ready && <Link href={`/verify?${scoped}`} className={buttonClasses("secondary", "sm")}>Verify against it<span className="sr-only">: {title}</span></Link>}
          {d.status === "uploaded" && <ProcessButton documentId={d.id} label="Process" about={title} />}
          {d.status === "failed" && isUploadVerified(d.processing_metadata) && <ProcessButton documentId={d.id} label="Retry" about={title} />}
          {(d.status === "uploaded" || d.status === "processing" || ready) && (
            <a href={`/documents/${d.id}/file`} target="_blank" rel="noopener noreferrer" className={buttonClasses("secondary", "sm")}>
              <ExternalLink className="size-3.5" aria-hidden /> Open<span className="sr-only"> {title} (new tab)</span>
            </a>
          )}
        </div>
        <div className="doc-foot">
          <p>{d.title && `${d.original_filename}, `}{formatBytes(d.file_size_bytes)}, added {formatDate(d.created_at)}</p>
          <div>
            {ready && <ProcessButton documentId={d.id} label="Reprocess" about={title} />}
            <form action={deleteDocument}>
              <input type="hidden" name="id" value={d.id} />
              <ConfirmSubmit about={title} message={`Permanently delete "${d.original_filename}" and its stored file? This cannot be undone.`} />
            </form>
          </div>
        </div>
      </div>
    </li>
  );
}
