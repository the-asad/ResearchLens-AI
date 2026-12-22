import { buttonClasses } from "@/components/ui/button";
import { EmptyState } from "./empty-state";

/** The workspace could not be read. A plain link reloads the page, so it works without JavaScript. */
export function LoadError({ what, href }: { what: string; href: string }) {
  return (
    <div role="alert">
      <EmptyState
        title={`${what} could not be loaded.`}
        description="ResearchLens could not reach your workspace just now. Nothing you saved has been changed."
        action={<a href={href} className={buttonClasses("primary")}>Try again</a>}
      />
    </div>
  );
}
