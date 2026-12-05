import type {
  SessionItem,
  SessionCustom,
} from '@qlan-ro/mainframe-client-core/sessions/view-model/chat-to-thread-custom';

export function item(
  id: string,
  overrides: Partial<SessionCustom> & { title?: string; status?: 'regular' | 'archived' } = {},
): SessionItem {
  const { title, status, ...custom } = overrides;
  return {
    id,
    title: title ?? `Session ${id}`,
    status: status ?? 'regular',
    custom: {
      projectId: 'proj-a',
      adapterId: 'claude',
      tags: [],
      pinned: false,
      temporary: false,
      noProject: false,
      status: 'active',
      displayStatus: 'idle',
      hasPending: false,
      detectedPrs: [],
      worktreeMissing: false,
      transcriptMissing: false,
      // A fixed default, not Date.now(): several cases rely on same-tick ties
      // breaking by id, which a real clock could occasionally not produce.
      updatedAt: 1_780_000_000_000,
      ...custom,
    },
  };
}

export function ids(rows: { item: SessionItem }[]): string[] {
  return rows.map((r) => r.item.id);
}

export function depths(rows: { item: SessionItem; depth: number }[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rows) out[r.item.id] = r.depth;
  return out;
}
