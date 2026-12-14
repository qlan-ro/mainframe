export function mergeOrderedRecords<T extends { id: string }>(
  primary: readonly T[],
  secondary: readonly T[],
  identity: (record: T) => string = (record) => record.id,
): readonly T[] {
  const anchors = new Set(primary.map(identity));
  const seen = new Set(anchors);
  const before = new Map<string, T[]>();
  let pending: T[] = [];
  for (const record of secondary) {
    const key = identity(record);
    if (!seen.has(key)) {
      seen.add(key);
      pending.push(record);
    } else if (anchors.delete(key) && pending.length) {
      before.set(key, pending);
      pending = [];
    }
  }
  if (!before.size && !pending.length) return primary;
  return [...primary.flatMap((record) => [...(before.get(identity(record)) ?? []), record]), ...pending];
}
