/** A quiet number beside a name, as in Finder's sidebar. Renders nothing when there is nothing to count. */
export function CountBadge({ count }: { count: number }) {
  if (count <= 0) return null;
  return <span className="text-xs font-semibold text-muted-foreground tabular-nums">{count}</span>;
}
