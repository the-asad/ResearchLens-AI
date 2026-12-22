"use client";

import Link from "next/link";
import { saveDraft, type DraftKind } from "@/lib/draft";

/** Opens Research Chat or Verify Claim with the text already written in its field. It is not submitted. */
export function DraftLink({ kind, text, projectId, className, children }: { kind: DraftKind; text: string; projectId: string; className?: string; children: React.ReactNode }) {
  return <Link href={`/${kind}?project=${projectId}`} className={className} onClick={() => saveDraft(kind, text)}>{children}</Link>;
}
