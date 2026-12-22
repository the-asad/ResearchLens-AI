/** An empty screen shows what will live there and gives the one step that fills it. */
export function EmptyState({ title, description, action, picture, level: Heading = "h2" }: {
  title: string;
  description: string;
  action?: React.ReactNode;
  picture?: React.ReactNode;
  level?: "h2" | "h3";
}) {
  return (
    <div className="empty">
      <div>
        <Heading className="font-serif text-[1.9rem] leading-tight tracking-[-0.015em] text-balance">{title}</Heading>
        <p className="mt-3 max-w-[48ch] text-base text-muted">{description}</p>
        {action && <div className="mt-6">{action}</div>}
      </div>
      {picture ?? (
        <div className="folder empty-folder" aria-hidden>
          <span className="paper" /><span className="paper" /><span className="empty-front" />
        </div>
      )}
    </div>
  );
}
