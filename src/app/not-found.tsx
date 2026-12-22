import Link from "next/link";
import { Logo } from "@/components/logo";
import { buttonClasses } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="flex flex-1 flex-col px-6 py-6 sm:px-10">
      <header><Logo /></header>
      <main className="mx-auto grid w-full max-w-4xl flex-1 items-center gap-12 py-16 md:grid-cols-2">
        <div>
          <h1 className="page-title">This page is not in the folder.</h1>
          <p className="mt-3 text-base text-muted">The address may be wrong, or the page may have moved.</p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link href="/" className={buttonClasses("primary")}>Back home</Link>
            <Link href="/dashboard" className={buttonClasses("secondary")}>Open workspace</Link>
          </div>
        </div>
        <div className="folder mx-auto h-48 w-full max-w-xs" aria-hidden>
          <div className="paper absolute inset-x-8 -top-7 h-40 rotate-[-3deg] px-6 pt-6 font-paper text-lg">
            Page 404
            <span className="mt-4 block h-1.5 w-full bg-border" /><span className="mt-3 block h-1.5 w-4/5 bg-border" />
          </div>
          <div className="absolute inset-x-0 bottom-0 h-28 rounded-b-xl rounded-t-md bg-[#cfbda3]" />
        </div>
      </main>
    </div>
  );
}
