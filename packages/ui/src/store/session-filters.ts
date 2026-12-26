import { create } from 'zustand';
import type { SyntheticTag } from '@qlan-ro/mainframe-types';
import type { ChatState } from '@/features/projects/project-tree';

export type Status = Exclude<ChatState, 'idle'>;
export type GroupBy = 'project' | 'status' | 'day';

export interface SessionFilters {
  statuses: Set<Status>;
  selectedTags: Set<string>;
  selectedSynthetic: Set<SyntheticTag>;
  groupBy: GroupBy;
  toggleStatus: (status: Status) => void;
  toggleTag: (t: string) => void;
  toggleSynthetic: (s: SyntheticTag) => void;
  setGroupBy: (mode: GroupBy) => void;
  clearSessionFilters: () => void;
}

function toggled<T>(set: Set<T>, value: T) {
  const next = new Set(set);
  if (!next.delete(value)) next.add(value);
  return next;
}

const cleared = () => ({
  statuses: new Set<Status>(),
  selectedTags: new Set<string>(),
  selectedSynthetic: new Set<SyntheticTag>(),
});

export const useSessionFilters = create<SessionFilters>((set) => ({
  ...cleared(),
  groupBy: 'project',
  setGroupBy: (groupBy) => set({ groupBy }),
  toggleStatus: (status) => set((s) => ({ statuses: toggled(s.statuses, status) })),
  toggleTag: (tag) => set((s) => ({ selectedTags: toggled(s.selectedTags, tag) })),
  toggleSynthetic: (kind) => set((s) => ({ selectedSynthetic: toggled(s.selectedSynthetic, kind) })),
  clearSessionFilters: () => set(cleared()),
}));
