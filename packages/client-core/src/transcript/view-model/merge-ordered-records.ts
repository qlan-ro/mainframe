export function mergeOrderedRecords<T extends { id: string }>(
  primary: readonly T[],
  secondary: readonly T[],
): readonly T[] {
  const anchors = new Set(primary.map(({ id }) => id));
  const seen = new Set(anchors);
  const before = new Map<string, T[]>();
  let pending: T[] = [];
  for (const record of secondary) {
    if (!seen.has(record.id)) {
      seen.add(record.id);
      pending.push(record);
    } else if (anchors.delete(record.id) && pending.length) {
      before.set(record.id, pending);
      pending = [];
    }
  }
  if (!before.size && !pending.length) return primary;
  return [...primary.flatMap((record) => [...(before.get(record.id) ?? []), record]), ...pending];
}
