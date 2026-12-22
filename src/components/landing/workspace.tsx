import Link from "next/link";
import { ChatIcon, DashboardIcon, DocumentsIcon, ProjectsIcon, VerifyIcon } from "@/components/app/nav-icons";
import { LogoDrawn } from "@/components/logo";
import { HeadsQuote, Lines, Sheet, Verdict } from "./parts";

/** The 51 stored passages of the example paper, page by page: t text, b table, f figure caption. */
const MAP = ["tt", "ttttt", "tttf", "ttttf", "tttt", "tttb", "tttttt", "tttb", "ttb", "ttttb", "tt", "tt", "ttf", "f", "f"];
const TYPE: Record<string, string> = { t: "text", b: "table", f: "figure" };

export const PassageMap = () => (
  <div className="pmap" aria-hidden>{MAP.map((p, i) => <span key={i} style={{ "--c": i } as React.CSSProperties}>{Array.from(p, (t, j) => <i key={j} data-type={TYPE[t]} />)}<b>{i === 0 || i === 4 || i === 9 || i === 14 ? i + 1 : ""}</b></span>)}</div>
);

const NAV = [
  { name: "Dashboard", icon: <DashboardIcon /> },
  { name: "Projects", icon: <ProjectsIcon /> },
  { name: "Documents", icon: <DocumentsIcon />, on: true },
  { name: "Research Chat", icon: <ChatIcon /> },
  { name: "Verify Claim", icon: <VerifyIcon /> },
];

/** What signing in opens: one project, one paper, its passages, and the two things you can do with them. */
export function Workspace() {
  return (
    <section id="workspace" className="space-scene" data-scene aria-labelledby="space-title">
      <div className="wrap">
        <div className="space-top">
          <h2 id="space-title">What opens when you sign in.</h2>
          <p className="lede">A project holds your papers, each paper becomes passages, and Research Chat and Verify Claim work from those.</p>
        </div>
        <div className="mock glass s4" role="img" aria-label="Illustration of the workspace: the project Transformer reading holds the paper Attention Is All You Need, stored as 51 evidence passages, 42 of text, 4 tables and 5 figure captions. Research Chat and Verify Claim use them.">
          <div className="mock-side" aria-hidden>
            <span className="mock-logo"><LogoDrawn /></span>
            <ul>{NAV.map((n) => <li key={n.name} data-now={n.on}><span>{n.icon}</span>{n.name}</li>)}</ul>
            <div className="mock-folder"><small>Latest project</small><p>Transformer reading</p></div>
          </div>
          <div className="mock-main" aria-hidden>
            <p className="mock-h">Transformer reading</p>
            <div className="mock-paper slab">
              <Sheet className="mock-sheet"><b>Attention Is All You Need</b><Lines w={[100, 92, 97, 60]} /></Sheet>
              <div>
                <p className="mock-title">Attention Is All You Need</p>
                <p className="mock-facts"><b>51</b> evidence passages from 15 pages</p>
                <PassageMap />
                <p className="mock-key"><span data-type="text">42 text</span><span data-type="table">4 tables</span><span data-type="figure">5 figure captions</span></p>
              </div>
            </div>
            <div className="mock-tools">
              <div className="slab"><span className="mock-tile"><ChatIcon /></span><div><p>Research Chat</p><small>Answers with their pages</small></div></div>
              <div className="slab"><span className="mock-tile"><VerifyIcon /></span><div><p>Verify Claim</p><small>Evidence, then a verdict</small></div></div>
            </div>
          </div>
        </div>
        <p className="quiet space-note">Illustration. The passage map is the real one for this paper.</p>
      </div>
    </section>
  );
}

/** Four doors into the workspace. Each card is a small piece of the page it opens. */
export function Explore() {
  const cards = [
    { href: "/chat", name: "Research Chat", text: "Ask questions grounded in your papers.", icon: <ChatIcon />, art: (
      <div className="xp-chat"><p className="slab">How many attention heads?</p><p className="glass">8 parallel attention heads. <span className="chip">E1</span></p><span className="sheet"><mark><HeadsQuote /></mark><small>Page 5</small></span></div>
    ) },
    { href: "/verify", name: "Verify Claim", text: "Test factual statements against evidence.", icon: <VerifyIcon />, art: (
      <div className="xp-verify"><p className="slab">“It was trained on 32 GPUs.”</p><span className="sheet"><mark>8 NVIDIA P100 GPUs</mark><small>Page 7</small></span><p className="outcome" data-tone="no"><Verdict tone="no">Contradicted</Verdict></p></div>
    ) },
    { href: "/documents", name: "Documents", text: "See papers and extracted evidence.", icon: <DocumentsIcon />, art: <div className="xp-docs slab"><b>Attention Is All You Need</b><PassageMap /></div> },
    { href: "/projects", name: "Projects", text: "Keep research scoped and organized.", icon: <ProjectsIcon />, art: (
      <div className="xp-proj"><span className="sheet"><b>Attention Is All You Need</b><Lines w={[100, 90, 60]} /></span><span className="sheet"><b>Your second paper</b><Lines w={[94, 100, 50]} /></span><p>Transformer reading</p></div>
    ) },
  ];
  return (
    <section id="explore" className="explore" data-scene aria-labelledby="explore-title">
      <div className="wrap">
        <h2 id="explore-title">Explore ResearchLens</h2>
        <ul>
          {cards.map((c) => (
            <li key={c.href}>
              <Link href={c.href} className="xp slab">
                <span className="xp-art" aria-hidden>{c.art}</span>
                <span className="xp-text"><span className="mock-tile" aria-hidden>{c.icon}</span><span><b>{c.name}</b><span>{c.text}</span></span></span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
