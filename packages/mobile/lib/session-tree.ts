/**
 * The rows to draw: a task row shows only while the row it nests under is
 * expanded (and itself drawn). `expanded` holds the ids whose tasks are open.
 */
export function visibleRows<T extends { id: string; relation?: string; parentId?: string }>(
  rows: readonly T[],
  expanded: ReadonlySet<string>,
): T[] {
  const shown = new Set<string>();
  const out: T[] = [];
  for (const row of rows) {
    if (row.relation === 'task' && (row.parentId == null || !shown.has(row.parentId) || !expanded.has(row.parentId))) {
      continue;
    }
    if (row.parentId != null && !shown.has(row.parentId)) continue;
    shown.add(row.id);
    out.push(row);
  }
  return out;
}
