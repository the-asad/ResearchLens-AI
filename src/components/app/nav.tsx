"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChatIcon, DashboardIcon, DocumentsIcon, ProjectsIcon, VerifyIcon } from "./nav-icons";

const ITEMS = [
  { href: "/dashboard", label: "Dashboard", short: "Dashboard", hint: "Where you left off", icon: DashboardIcon },
  { href: "/projects", label: "Projects", short: "Projects", hint: "One folder per question", icon: ProjectsIcon },
  { href: "/documents", label: "Documents", short: "Documents", hint: "Papers and their passages", icon: DocumentsIcon },
  { href: "/chat", label: "Research Chat", short: "Chat", hint: "Answers with their pages", icon: ChatIcon },
  { href: "/verify", label: "Verify Claim", short: "Verify", hint: "Evidence, then a verdict", icon: VerifyIcon },
];

/**
 * All five destinations, always visible. The same list is a full sidebar on wide screens, a labelled rail
 * on tablets and a bar under the thumb on phones; only the CSS differs (workspace.css).
 */
export function AppNav({ place }: { place: "side" | "bottom" }) {
  const pathname = usePathname();
  const current = ITEMS.findIndex((i) => pathname === i.href || pathname.startsWith(`${i.href}/`));
  return (
    <nav className={`nav nav-${place}`} aria-label="Main">
      {place === "side" && current >= 0 && <span className="nav-pill" data-at={current} aria-hidden />}
      <ul>
        {ITEMS.map((item, i) => (
          <li key={item.href}>
            <Link href={item.href} aria-current={i === current ? "page" : undefined}>
              <span className="nav-tile"><item.icon /></span>
              <span className="nav-text">
                <span className="nav-label">{item.label}</span>
                <span className="nav-short">{item.short}</span>
                <span className="nav-hint">{item.hint}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
