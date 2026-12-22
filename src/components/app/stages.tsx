import { Check, X } from "lucide-react";
import type { Stage, StageState } from "@/lib/document-view";
import { cn } from "@/lib/utils";

const WORD: Record<StageState, string> = { done: "done", now: "in progress", next: "not yet", failed: "failed" };

/** The stages a document has really been through. State is carried by shape and words, not colour alone. */
export function Stages({ stages, className }: { stages: Stage[]; className?: string }) {
  return (
    <ol className={cn("flex flex-wrap items-center gap-x-2 gap-y-1 text-sm", className)} aria-label="Processing stages">
      {stages.map((s, i) => (
        <li key={s.label} className={cn("flex items-center gap-2", s.state === "next" ? "text-subtle" : s.state === "failed" ? "text-danger" : "text-muted")}>
          {i > 0 && <span className="h-px w-4 bg-border-strong" aria-hidden />}
          <span aria-hidden className={cn("grid size-4 place-items-center rounded-full border", s.state === "done" ? "border-walnut bg-walnut text-chalk" : s.state === "failed" ? "border-danger text-danger" : s.state === "now" ? "border-2 border-accent" : "border-border-strong")}>
            {s.state === "done" && <Check className="size-2.5" strokeWidth={3.5} />}
            {s.state === "failed" && <X className="size-2.5" strokeWidth={3.5} />}
            {s.state === "now" && <span className="size-1.5 rounded-full bg-accent" />}
          </span>
          {s.label}<span className="sr-only">, {WORD[s.state]}</span>
        </li>
      ))}
    </ol>
  );
}

/** A page from the reader's own library: small paper thumbnail used wherever a document is listed. */
export function PaperThumb({ note = false, className }: { note?: boolean; className?: string }) {
  return (
    <span aria-hidden className={cn("relative block h-14 w-11 shrink-0 px-2 pt-2.5 shadow-[var(--shadow-paper)]", note ? "bg-[#fae9a4]" : "border border-border bg-surface", className)}>
      {note ? <span className="block font-script text-lg leading-none text-pen">note</span> : [90, 100, 80, 95, 55].map((w, i) => <span key={i} className={cn("mb-1 block h-[3px]", i === 2 ? "bg-marker" : "bg-border")} style={{ width: `${w}%` }} />)}
    </span>
  );
}
