import Link from "next/link";
import { BackdropToggle } from "@/components/app/backdrop";
import { Logo } from "@/components/logo";

/** `base` is "/" on pages other than the homepage, so section links still lead somewhere. */
export function Footer({ base = "" }: { base?: string }) {
  const cols: { title: string; links: { href: string; label: string }[] }[] = [
    { title: "Product", links: [{ href: "/chat", label: "Research Chat" }, { href: "/verify", label: "Verify Claim" }, { href: "/documents", label: "Documents" }] },
    { title: "Project", links: [{ href: "#how", label: "How it works" }, { href: "#system", label: "Architecture" }, { href: "#privacy", label: "Privacy" }, { href: "/tour", label: "Product tour" }] },
    { title: "Account", links: [{ href: "/login", label: "Sign in" }, { href: "/signup", label: "Create account" }] },
  ];
  return (
    <footer className="footer">
      <div className="wrap footer-grid">
        <div>
          <div className="footer-logo"><Logo /><BackdropToggle /></div>
          <p>Cited answers, claim verification and private research workspaces.</p>
        </div>
        {cols.map((c) => (
          <nav key={c.title} aria-label={c.title}>
            <p>{c.title}</p>
            <ul>
              {c.links.map((l) => (
                <li key={l.label}>{l.href.startsWith("#") ? <a href={`${base}${l.href}`}>{l.label}</a> : <Link href={l.href}>{l.label}</Link>}</li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <p className="wrap credit">Example sentences and figures: Vaswani et al., “Attention Is All You Need”, 2017. Shown as illustrations, not as ResearchLens results.</p>
    </footer>
  );
}
