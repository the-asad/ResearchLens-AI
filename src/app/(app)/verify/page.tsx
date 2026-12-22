import { LoadError } from "@/components/app/load-error";
import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { getGuides } from "@/lib/guide";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/app/page-header";
import { Loading, Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/app/empty-state";
import { PaperToEvidence } from "@/components/app/paper-to-evidence";
import { buttonClasses } from "@/components/ui/button";
import { VerifyClaim, type VerifyProject } from "./verify-claim";

export const metadata: Metadata = { title: "Verify Claim" };

export default function VerifyPage({ searchParams }: PageProps<"/verify">) {
  return (
    <>
      <PageHeader
        title="Test a claim against your papers"
        actions={<span className="rounded-md bg-warning-soft px-3 py-1.5 text-sm text-warning" title="Verdict thresholds have not yet been calibrated against a second human annotation.">Research preview, calibration pending</span>}
        description="You see the evidence and each paper’s position first. The verdict comes last, and rests on them."
      />
      <Suspense fallback={<Loading label="Loading your projects"><div className="slab composer composer-wait" aria-hidden><Skeleton className="h-11 w-80 max-w-full" /><Skeleton className="mt-5 h-32 rounded-2xl" /><div className="mt-5 flex flex-wrap gap-2">{[56, 72, 60, 64].map((w) => <Skeleton key={w} className="h-11 rounded-full" style={{ width: w * 4 }} />)}</div></div></Loading>}>
        <VerifyWorkspace searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function VerifyWorkspace({ searchParams }: { searchParams: PageProps<"/verify">["searchParams"] }) {
  await requireUser();
  const { project, paper } = await searchParams;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("projects")
    .select("id, name, documents(id, title, original_filename, status, page_count)")
    .order("created_at", { ascending: false });
  if (error) return <LoadError what="Your projects" href="/verify" />;

  const projects: VerifyProject[] = data
    .map((p) => ({
      id: p.id,
      name: p.name,
      documents: (p.documents ?? [])
        .filter((d) => d.status === "ready")
        .map((d) => ({ id: d.id, title: d.title ?? d.original_filename, pages: d.page_count })),
    }))
    .filter((p) => p.documents.length > 0);

  if (projects.length === 0) {
    return (
      <EmptyState
        title="A claim needs papers to stand against."
        description="Add a paper and process it. Then try a plain factual statement, such as “The base model uses 8 attention heads.”"
        picture={<PaperToEvidence />}
        action={
          <Link href="/documents" className={buttonClasses("primary")}>
            Add a paper
          </Link>
        }
      />
    );
  }
  // Only ever one of the reader's own projects: an unknown id falls back to the newest.
  const initial = projects.find((p) => p.id === project) ?? projects[0];
  const only = initial.documents.find((d) => d.id === paper)?.id;
  return <VerifyClaim key={`${initial.id}:${only ?? ""}`} projects={projects} initialProjectId={initial.id} initialPaperId={only} guides={await getGuides()} />;
}
