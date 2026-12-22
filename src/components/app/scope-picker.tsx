"use client";

import { ArrowUpRight, Check } from "lucide-react";
import { Label, Select } from "@/components/ui/input";
import { plural } from "@/lib/document-view";

export type ScopeProject = { id: string; name: string; documents: { id: string; title: string; pages: number | null }[] };

/** One sheet to write on, with the project and papers it will search in plain sight above it. */
export function Composer({ id, projects, projectId, selected, onProject, onToggle, children }: {
  id: string;
  projects: ScopeProject[];
  projectId: string;
  selected: string[];
  onProject: (id: string) => void;
  onToggle: (id: string) => void;
  children: React.ReactNode;
}) {
  const project = projects.find((p) => p.id === projectId)!;
  const all = project.documents.length;
  return (
    <div className="slab composer">
      <div className="composer-scope">
        <div className="scope-project">
          <Label htmlFor={id} className="mb-0 shrink-0 font-normal text-muted">Searching in</Label>
          <Select id={id} value={projectId} onChange={(e) => onProject(e.target.value)} className="scope-select">
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        </div>
        <fieldset className="min-w-0">
          <legend className="sr-only">Papers to search</legend>
          <div className="scope-papers">
            {project.documents.map((d) => (
              <button key={d.id} type="button" aria-pressed={selected.includes(d.id)} onClick={() => onToggle(d.id)} title={d.title}>
                <span className="scope-check" aria-hidden><Check className="size-3" strokeWidth={3} /></span>
                <span className="truncate">{d.title}</span>
              </button>
            ))}
          </div>
          <p className="scope-note">{selected.length ? `Only ${selected.length === 1 ? "this paper" : `these ${selected.length} papers`}. Choose again to clear.` : all === 1 ? "The only indexed paper here." : `All ${all} papers. Choose some to narrow the search.`}</p>
        </fieldset>
      </div>
      <div className="composer-sheet">{children}</div>
    </div>
  );
}

export function scopeText(selected: number, project: ScopeProject) {
  const n = project.documents.length;
  const all = n === 1 ? "the one paper" : n === 2 ? "both papers" : `all ${n} papers`;
  return `${selected ? plural(selected, "selected paper") : all} in ${project.name}`;
}

/** Smoothly bring an element into view, unless the reader asked for less motion. */
export function reveal(id: string) {
  const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "nearest" }));
}

export function pageLabel(start: number | null, end: number | null) {
  if (start == null) return "Page unknown";
  return end == null || end === start ? `Page ${start}` : `Pages ${start}–${end}`;
}

/** The end of the thread: the stored paper, opened at the page the passage came from. */
export function PageLink({ documentId, page, title }: { documentId: string; page: number | null; title: string }) {
  return (
    <a href={`/documents/${documentId}/file#page=${page ?? 1}`} target="_blank" rel="noopener noreferrer" className="page-link">
      {page == null ? "Open file" : `Open page ${page}`}<ArrowUpRight className="size-4" aria-hidden /><span className="sr-only"> of {title} (new tab)</span>
    </a>
  );
}

/** Same shapes and the same order as the finished result: evidence first, what rests on it after. */
export function ResultSkeleton({ text, kind }: { text: string; kind: "answer" | "verdict" }) {
  const bar = (w: number, i: number) => <span key={i} className="wait-bar" style={{ width: `${w}%` }} />;
  return (
    <div className="wait" data-kind={kind}>
      <p>{text}</p>
      <div className="wait-shapes" aria-hidden>
        <div className="wait-evidence">{[0, 1].map((n) => <div key={n} className="paper wait-slip">{[24, 100, 92, 58].map(bar)}</div>)}</div>
        {kind === "verdict" && <div className="wait-matrix">{[0, 1, 2].map((r) => <div key={r}>{[70, 46, 60].map(bar)}</div>)}</div>}
        <div className="wait-end">{(kind === "answer" ? [34, 100, 96, 62] : [52, 88, 70]).map(bar)}</div>
      </div>
    </div>
  );
}
