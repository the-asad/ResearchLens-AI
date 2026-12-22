/** Where in the paper a passage sits: one mark per page, the passage's own page filled. */
export function PageLocator({ page, to, pages }: { page: number | null; to?: number | null; pages: number | null | undefined }) {
  if (!page || !pages || pages > 60 || page > pages) return null;
  return (
    <span className="locator">
      <span aria-hidden>{Array.from({ length: pages }, (_, i) => <i key={i} data-on={i + 1 >= page && i + 1 <= (to ?? page)} />)}</span>
      Page {page} of {pages}
    </span>
  );
}
