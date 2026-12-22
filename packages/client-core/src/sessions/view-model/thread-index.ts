type Entry = { id: string; remoteId?: string | undefined };

interface Index<T> {
  byId: ReadonlyMap<string, T>;
  byRemote: ReadonlyMap<string, T>;
  first: ReadonlyMap<string, T>;
}

const snapshots = new WeakMap<readonly Entry[], Index<Entry>>();

export function threadIndex<T extends Entry>(items: readonly T[]): Index<T> {
  const cached = snapshots.get(items);
  if (cached) return cached as Index<T>;
  const byId = new Map<string, T>();
  const byRemote = new Map<string, T>();
  const first = new Map<string, T>();
  for (const item of items) {
    byId.set(item.id, item);
    if (!first.has(item.id)) first.set(item.id, item);
    if (item.remoteId == null) continue;
    if (!byRemote.has(item.remoteId)) byRemote.set(item.remoteId, item);
    if (!first.has(item.remoteId)) first.set(item.remoteId, item);
  }
  const index = { byId, byRemote, first };
  snapshots.set(items, index);
  return index;
}
