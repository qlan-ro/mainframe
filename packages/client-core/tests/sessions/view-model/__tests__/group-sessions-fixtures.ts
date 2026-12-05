import type {
  SessionItem,
  SessionCustom,
} from '@qlan-ro/mainframe-client-core/sessions/view-model/chat-to-thread-custom';

export const NOW = new Date(2026, 5, 7, 12, 0, 0).getTime(); // Sun Jun 7 2026 12:00 local
export const TODAY_0900 = new Date(2026, 5, 7, 9, 0, 0).getTime();
export const TODAY_1100 = new Date(2026, 5, 7, 11, 0, 0).getTime();
export const YESTERDAY_1000 = new Date(2026, 5, 6, 10, 0, 0).getTime();
export const EARLIER_MON = new Date(2026, 5, 1, 8, 0, 0).getTime();

export function item(id: string, overrides: Partial<SessionCustom> & { title?: string } = {}): SessionItem {
  const { title, ...custom } = overrides;
  return {
    id,
    title: title ?? `Session ${id}`,
    status: 'regular',
    custom: {
      projectId: 'proj-a',
      adapterId: 'claude',
      tags: [],
      pinned: false,
      status: 'active',
      displayStatus: 'idle',
      hasPending: false,
      detectedPrs: [],
      worktreeMissing: false,
      temporary: false,
      noProject: false,
      transcriptMissing: false,
      updatedAt: TODAY_1100,
      ...custom,
    },
  };
}

export function labels(groups: { label: string }[]): string[] {
  return groups.map((g) => g.label);
}

export function idsOf(groups: { label: string; items: SessionItem[] }[], label: string): string[] {
  return (groups.find((g) => g.label === label)?.items ?? []).map((i) => i.id);
}
