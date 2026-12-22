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
import { ResearchChat, type ChatProject } from "./research-chat";

export const metadata: Metadata = { title: "Research Chat" };

export default function ChatPage({ searchParams }: PageProps<"/chat">) {
  return (
    <>
      <PageHeader
        title="Ask your papers"
        description="ResearchLens searches this project’s evidence before answering. Every citation opens its page."
      />
      <Suspense fallback={<Loading label="Loading your projects"><div className="slab composer composer-wait" aria-hidden><Skeleton className="h-11 w-80 max-w-full" /><Skeleton className="mt-5 h-32 rounded-2xl" /><div className="mt-5 flex flex-wrap gap-2">{[56, 72, 60, 64].map((w) => <Skeleton key={w} className="h-11 rounded-full" style={{ width: w * 4 }} />)}</div></div></Loading>}>
        <ChatWorkspace searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function ChatWorkspace({ searchParams }: { searchParams: PageProps<"/chat">["searchParams"] }) {
  await requireUser();
  const { project, paper } = await searchParams;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("projects")
    .select("id, name, documents(id, title, original_filename, status, page_count)")
    .order("created_at", { ascending: false });
  if (error) return <LoadError what="Your projects" href="/chat" />;

  const projects: ChatProject[] = data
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
        title="There is nothing to ask yet."
        description="Research Chat answers only from your own papers. Add one and process it; then you can ask things like “Which datasets were used?” and open the page behind the answer."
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
  return <ResearchChat key={`${initial.id}:${only ?? ""}`} projects={projects} initialProjectId={initial.id} initialPaperId={only} guides={await getGuides()} />;
}
