import Link from "next/link";
import { Backdrop, BackdropToggle } from "@/components/app/backdrop";
import { Logo } from "@/components/logo";
import "@/components/landing/home.css";
import "@/components/landing/story.css";
import "@/components/landing/scenes.css";
import "./auth.css";

/* The entrance to the workspace, on the same desk. Each page puts its form first; what stands beside and below it differs. */
export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="home auth">
      <Backdrop />
      <a href="#auth-form" className="skip">Skip to the form</a>
      <header className="auth-top">
        <div className="bar glass"><div className="bar-row"><Logo /><BackdropToggle /><nav aria-label="Site"><Link href="/">Home</Link><Link href="/tour">Product tour</Link></nav></div></div>
      </header>
      <main>{children}</main>
    </div>
  );
}
