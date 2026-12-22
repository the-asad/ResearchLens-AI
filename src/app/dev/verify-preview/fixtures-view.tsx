"use client";

import { Result } from "@/app/(app)/verify/verify-result";
import type { VerifyClaimView } from "@/lib/claims/product";

/** Client wrapper: renders fixture verdict views with the real Verify Claim result component. */
export function FixturesView({ views }: { views: [string, VerifyClaimView][] }) {
  return (
    <>
      {views.map(([label, v], i) => (
        <section key={label} className="rounded-xl border border-border bg-surface shadow-[var(--shadow-card)]">
          <header className="border-b border-border px-5 py-5 sm:px-7">
            <p className="text-sm text-muted">Fixture: {label}</p>
            <h2 className="font-serif text-[1.6rem] leading-tight">“{v.claim}”</h2>
          </header>
          <Result view={v} runId={i + 1} />
        </section>
      ))}
    </>
  );
}
