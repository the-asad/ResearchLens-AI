import Link from "next/link";

const LOGO = "inline-flex items-center gap-2 font-semibold tracking-tight text-foreground";

export const Logo = ({ href = "/" }: { href?: string }) => <Link href={href} className={LOGO}><LogoFace /></Link>;
/** The same mark in a drawing, where it leads nowhere. */
export const LogoDrawn = () => <span className={LOGO}><LogoFace /></span>;

function LogoFace() {
  return (
    <>
      {/* A page under a lens, with one line marked. */}
      <svg viewBox="0 0 28 28" className="size-7 shrink-0" fill="none" aria-hidden>
        <rect width="28" height="28" rx="7" fill="#2c231d" />
        <path d="M8 6.5h8.5L20 10v7.2M8 6.5v15h5.5" stroke="#f6efe4" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" />
        <path d="M11 12.2h5.6" stroke="#ffe08a" strokeWidth="2.4" strokeLinecap="round" />
        <circle cx="17" cy="18" r="3.4" stroke="#e59a6f" strokeWidth="1.7" /><path d="m19.6 20.6 2.4 2.4" stroke="#e59a6f" strokeWidth="1.9" strokeLinecap="round" />
      </svg>
      <span>ResearchLens <span className="text-accent-ink">AI</span></span>
    </>
  );
}
