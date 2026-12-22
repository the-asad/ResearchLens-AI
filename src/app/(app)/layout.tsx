import { Suspense } from "react";
import { Logo } from "@/components/logo";
import { Backdrop, BackdropToggle } from "@/components/app/backdrop";
import { AppNav } from "@/components/app/nav";
import { CurrentProject } from "@/components/app/current-project";
import { UserMenu } from "@/components/app/user-menu";
import { Skeleton } from "@/components/ui/skeleton";
import "@/components/app/workspace.css";
import "@/components/app/desk.css";
import "@/components/app/pages.css";
import "@/components/app/lessons/lessons.css";

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="shell">
      <Backdrop />
      <a href="#workspace-main" className="skip-link">Skip to content</a>
      <aside className="side" aria-label="Workspace">
        <div className="side-logo"><Logo href="/dashboard" /><BackdropToggle /></div>
        <AppNav place="side" />
        <div className="side-foot">
          <Suspense fallback={<Skeleton className="side-project-wait" />}><CurrentProject /></Suspense>
          <Suspense fallback={<Skeleton className="h-14 w-full" />}><UserMenu /></Suspense>
        </div>
      </aside>
      <div className="shell-page">
        <header className="phone-top">
          <Logo href="/dashboard" />
          <Suspense fallback={null}><UserMenu /></Suspense>
        </header>
        <main id="workspace-main" tabIndex={-1}>{children}</main>
      </div>
      <AppNav place="bottom" />
    </div>
  );
}
