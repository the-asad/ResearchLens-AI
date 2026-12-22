/** Remounts on every move between workspace pages, so each one arrives with the same short settle (desk.css). */
export default function WorkspaceTemplate({ children }: { children: React.ReactNode }) {
  return <div className="page-in">{children}</div>;
}
