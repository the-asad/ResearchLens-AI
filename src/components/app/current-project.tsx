import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { evidenceMix, passageCount, plural } from "@/lib/document-view";
import { getWorkspace, latestProject } from "@/lib/workspace";

/** Sidebar context: the folder that last received a paper, and what can be searched in it. */
export async function CurrentProject() {
  if (!(await getCurrentUser())) return null;
  const p = latestProject((await getWorkspace()) ?? []);
  if (!p) return null;
  const ready = p.documents.filter((d) => d.status === "ready");
  const passages = ready.reduce((n, d) => n + passageCount(d.processing_metadata), 0);
  const mix = new Map<string, number>();
  for (const d of ready) {
    const m = evidenceMix(d.processing_metadata);
    if (m.length) m.forEach((x) => mix.set(x.type, (mix.get(x.type) ?? 0) + x.count));
    else mix.set("text", (mix.get("text") ?? 0) + passageCount(d.processing_metadata));
  }
  return (
    <Link href={`/documents?project=${p.id}`} className="side-project">
      <span className="side-project-sheets" aria-hidden><i /><i /></span>
      <span className="side-project-front">
        <span className="side-project-tab">Latest project</span>
        <span className="side-project-name" title={p.name}>{p.name}</span>
        {passages > 0 && <span className="type-bar" aria-hidden>{[...mix].map(([t, n]) => <i key={t} data-type={t} style={{ flexGrow: n }} />)}</span>}
        <span className="side-project-facts">
          {p.documents.length === 0 ? "No papers yet" : ready.length === p.documents.length ? plural(ready.length, "paper") : `${ready.length} of ${plural(p.documents.length, "paper")} indexed`}
          {passages > 0 && `, ${plural(passages, "passage")}`}
        </span>
      </span>
    </Link>
  );
}
