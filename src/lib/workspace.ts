import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

/**
 * The signed-in reader's projects with their documents, newest project first (row-level security limits it
 * to their own). Cached per request, so the sidebar and the page it surrounds share one query.
 */
export const getWorkspace = cache(async () => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("projects")
    .select("id, name, description, created_at, documents(id, title, original_filename, status, kind, page_count, processing_metadata, created_at)")
    .order("created_at", { ascending: false });
  return error ? null : data;
});

export type WorkspaceProject = NonNullable<Awaited<ReturnType<typeof getWorkspace>>>[number];

/** The project that most recently received a document; without documents, the newest project. */
export function latestProject(projects: WorkspaceProject[]) {
  const newest = (p: WorkspaceProject) => p.documents.reduce((m, d) => (d.created_at > m ? d.created_at : m), "");
  return projects.reduce<WorkspaceProject | undefined>((best, p) => (!best || newest(p) > newest(best) ? p : best), undefined);
}
