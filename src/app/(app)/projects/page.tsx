import { LoadError } from "@/components/app/load-error";
import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { Plus } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { getWorkspace, latestProject, type WorkspaceProject } from "@/lib/workspace";
import { ConfirmSubmit } from "@/components/app/confirm-submit";
import { EmptyState } from "@/components/app/empty-state";
import { PageHeader } from "@/components/app/page-header";
import { buttonClasses } from "@/components/ui/button";
import { Scenes } from "@/components/app/scenes";
import { Loading, Skeleton } from "@/components/ui/skeleton";
import { passageCount, plural } from "@/lib/document-view";
import { formatDate } from "@/lib/utils";
import { deleteProject } from "../actions";
import { ProjectForm } from "./project-form";

export const metadata: Metadata = { title: "Projects" };

export default function ProjectsPage() {
  return (
    <>
      <PageHeader
        title="Projects"
        description="One folder for each research question. Research Chat and Verify Claim only search the folder you choose."
        actions={<a href="#new-project" className={buttonClasses("primary", "md", "lg:hidden")}><Plus className="size-4" aria-hidden />New project</a>}
      />
      <div className="projects">
        <section aria-label="Your projects" className="min-w-0">
          <Suspense fallback={<Loading label="Loading your projects"><div className="grid gap-5" aria-hidden>{[0, 1].map((i) => <div key={i} className="slab space space-wait"><Skeleton className="h-40 rounded-md" /><div><Skeleton className="h-8 w-3/5" /><Skeleton className="mt-4 h-4 w-4/5" /><Skeleton className="mt-8 h-10 w-56" /></div></div>)}</div></Loading>}>
            <ProjectList />
          </Suspense>
        </section>
        <section id="new-project" aria-labelledby="new-title" className="slab new-project">
          <h2 id="new-title" className="section-title">New project</h2>
          <p className="mb-5 mt-1 text-[15px] text-muted">Name it after the question. Only you can see it.</p>
          <ProjectForm />
        </section>
      </div>
    </>
  );
}

function facts(p: WorkspaceProject) {
  const count = p.documents.length;
  const ready = p.documents.filter((d) => d.status === "ready");
  const failed = p.documents.filter((d) => d.status === "failed").length;
  return {
    count,
    ready: ready.length,
    failed,
    passages: ready.reduce((n, d) => n + passageCount(d.processing_metadata), 0),
    status: count === 0 ? "No papers yet" : ready.length === count ? "All indexed" : `${ready.length} of ${count} indexed${failed ? `, ${failed} failed` : ""}`,
  };
}

/** The folder that last received a paper comes first. */
async function ProjectList() {
  await requireUser();
  const data = await getWorkspace();
  if (!data) return <LoadError what="Your projects" href="/projects" />;
  if (data.length === 0)
    return <EmptyState title="Create your first research workspace." description="A project is a folder for one question. Give it a name in the form, then add the papers that might answer it." />;

  const first = latestProject(data)!;
  return (
    <>
      <ul className="grid grid-cols-1 gap-5">{[first, ...data.filter((p) => p.id !== first.id)].map((p) => <Space key={p.id} project={p} />)}</ul>
      <Scenes />
    </>
  );
}

/** One project as an object: a folder with its own papers standing in it, and what can be done with it. */
function Space({ project: p }: { project: WorkspaceProject }) {
  const f = facts(p);
  const sheets = p.documents.slice(0, 3);
  const parts = [["ready", f.ready], ["waiting", f.count - f.ready - f.failed], ["failed", f.failed]] as const;
  return (
    <li className="slab space" data-scene>
      <Link href={`/documents?project=${p.id}`} className="space-folder" data-n={sheets.length}>
        <span className="sr-only">Papers in {p.name}</span>
        <span className="space-back" aria-hidden />
        {sheets.map((d, i) => (
          <span key={d.id} className="paper space-sheet" data-note={d.kind === "note"} style={{ "--i": i } as React.CSSProperties} aria-hidden>
            <b>{d.title ?? d.original_filename}</b><i /><i /><i />
          </span>
        ))}
        <span className="space-front" aria-hidden><span>{f.count === 0 ? "Empty" : plural(f.count, "paper")}</span></span>
      </Link>
      <div className="space-body">
        <h2>{p.name}</h2>
        {p.description && <p className="line-clamp-2 max-w-[60ch] text-base text-muted">{p.description}</p>}
        <p className="space-facts">{f.passages > 0 && <><b>{f.passages.toLocaleString("en")}</b> evidence {f.passages === 1 ? "passage" : "passages"}. </>}{f.status}.</p>
        {f.count > 0 && <span className="space-index" aria-hidden>{parts.map(([k, n]) => n > 0 && <i key={k} data-kind={k} style={{ flexGrow: n }} />)}</span>}
        <div className="space-actions">
          <Link href={`/documents?project=${p.id}`} className={buttonClasses("primary", "sm")}>{f.count ? "Open" : "Add papers"}<span className="sr-only"> {f.count ? "" : "to "}{p.name}</span></Link>
          {f.ready > 0 && <Link href={`/chat?project=${p.id}`} className={buttonClasses("secondary", "sm")}>Ask<span className="sr-only"> {p.name}</span></Link>}
          {f.ready > 0 && <Link href={`/verify?project=${p.id}`} className={buttonClasses("secondary", "sm")}>Verify<span className="sr-only"> a claim in {p.name}</span></Link>}
          <form action={deleteProject} className="ml-auto">
            <input type="hidden" name="id" value={p.id} />
            <ConfirmSubmit about={p.name} message={`Delete "${p.name}" and permanently remove its ${f.count} paper(s) and stored files? This cannot be undone.`} />
          </form>
        </div>
        <p className="space-date">Created {formatDate(p.created_at)}</p>
      </div>
    </li>
  );
}
