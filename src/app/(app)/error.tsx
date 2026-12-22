"use client";

import { Button, buttonClasses } from "@/components/ui/button";
import Link from "next/link";

/** The page failed, not the reader. Say what is safe, and give two ways on. */
export default function AppError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div role="alert" className="empty">
      <div>
        <h1 className="page-title">This page could not be loaded.</h1>
        <p className="mt-3 max-w-[48ch] text-base text-muted">ResearchLens could not reach your workspace just now. Your projects and papers have not been changed.</p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Button onClick={reset}>Try again</Button>
          <Link href="/dashboard" className={buttonClasses("secondary")}>Back to the desk</Link>
        </div>
      </div>
      <div className="folder empty-folder" aria-hidden><span className="paper" /><span className="paper" /><span className="empty-front" /></div>
    </div>
  );
}
