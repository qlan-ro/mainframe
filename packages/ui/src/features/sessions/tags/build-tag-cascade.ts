/**
 * Pure cascade-mirror math (spec §5.5).
 *
 * A renamed tag cascades in SQLite but emits NO chat.updated for affected
 * chats, so the client rewrites custom.tags across loaded threads.
 * Only threads that actually carry `from` produce an update.
 */
export interface TagCascadeUpdate {
  id: string;
  newTags: string[];
}

export interface ThreadTagSnapshot {
  id: string;
  custom: { tags: string[] };
}

export function buildTagCascade(threads: ThreadTagSnapshot[], from: string, to: string): TagCascadeUpdate[] {
  const updates: TagCascadeUpdate[] = [];
  for (const t of threads) {
    if (!t.custom.tags.includes(from)) continue;
    const newTags = Array.from(new Set(t.custom.tags.map((x) => (x === from ? to : x))));
    updates.push({ id: t.id, newTags });
  }
  return updates;
}
