"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Menu, X } from "lucide-react";
import { Logo } from "@/components/logo";
import { cn } from "@/lib/utils";

const links = [
  { href: "#how", label: "How it works" },
  { href: "#ask", label: "Ask" },
  { href: "#verify", label: "Verify" },
  { href: "#workspace", label: "Workspace" },
  { href: "#privacy", label: "Privacy" },
];

/** Floating glass navigation: one warm tone on every section, so it never has to guess what is under it. */
export function SiteHeader({ base = "" }: { base?: string }) {
  const [open, setOpen] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [section, setSection] = useState<string | null>(null);
  const row = useRef<HTMLElement>(null);
  const key = useRef<HTMLSpanElement>(null);
  // The raised key slides to the section being read, as it slides between pages in the workspace.
  useEffect(() => {
    const place = () => {
      const at = row.current?.querySelector<HTMLElement>("[aria-current]");
      const k = key.current;
      if (!k) return;
      k.style.opacity = at ? "1" : "0";
      if (!at) return;
      k.style.translate = `${at.offsetLeft}px 0`;
      k.style.width = `${at.offsetWidth}px`;
    };
    place();
    window.addEventListener("resize", place);
    let live = true;
    document.fonts?.ready.then(() => live && place());
    return () => {
      live = false;
      window.removeEventListener("resize", place);
    };
  }, [section]);
  // Signed-in hint without any request: the Supabase session cookie's NAME is readable by the page.
  // A stale cookie only means "Open workspace" leads to the sign-in page.
  useEffect(() => {
    const t = window.setTimeout(() => setSignedIn(/(?:^|;\s*)sb-[^=]+-auth-token(?:\.\d+)?=/.test(document.cookie)), 0);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    let raf = 0;
    const update = () => {
      raf = 0;
      // Looked up every time: a list kept from mount goes stale as soon as a section is replaced.
      let reading: HTMLElement | undefined;
      for (const el of document.querySelectorAll<HTMLElement>("main > section")) {
        if (el.getBoundingClientRect().top <= window.innerHeight * 0.45) reading = el;
      }
      setSection(reading?.id ? `#${reading.id}` : null);
    };
    const queue = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    queue();
    window.addEventListener("scroll", queue, { passive: true });
    window.addEventListener("resize", queue);
    return () => {
      window.removeEventListener("scroll", queue);
      window.removeEventListener("resize", queue);
      cancelAnimationFrame(raf);
    };
  }, []);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      document.getElementById("landing-menu-button")?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <header className="site-header">
      <div className={cn("bar glass", open && "open")}>
        <div className="bar-row">
          <Logo />
          <nav ref={row} className="bar-links" aria-label="Site">
            <span ref={key} className="bar-key" aria-hidden />
            {links.map((l) => (
              <a key={l.href} href={`${base}${l.href}`} aria-current={section === l.href ? "location" : undefined}>{l.label}</a>
            ))}
            <Link href="/tour" aria-current={base ? "page" : undefined}>Tour</Link>
          </nav>
          <div className="bar-actions">
            {signedIn ? (
              <Link href="/dashboard" className="btn primary small">Open workspace</Link>
            ) : (
              <>
                <Link href="/login" className="bar-signin">Sign in</Link>
                <Link href="/signup" className="btn primary small">Start researching</Link>
              </>
            )}
          </div>
          <button id="landing-menu-button" type="button" className="bar-menu" aria-expanded={open} aria-controls="landing-menu" aria-label={open ? "Close menu" : "Open menu"} onClick={() => setOpen((o) => !o)}>
            {open ? <X className="size-5" aria-hidden /> : <Menu className="size-5" aria-hidden />}
          </button>
        </div>
        {open && (
          <div id="landing-menu" className="bar-panel">
            <nav aria-label="Site menu">
              {links.map((l) => <a key={l.href} href={`${base}${l.href}`} onClick={() => setOpen(false)}>{l.label}</a>)}
              <Link href="/tour">Product tour</Link>
              {!signedIn && <Link href="/login">Sign in</Link>}
            </nav>
            <Link href={signedIn ? "/dashboard" : "/signup"} className="btn primary">{signedIn ? "Open workspace" : "Start researching"}</Link>
          </div>
        )}
      </div>
    </header>
  );
}
