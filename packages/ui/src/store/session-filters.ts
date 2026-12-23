/** How the sessions list is filtered and sorted. Not persisted. */
import { create } from 'zustand';
import type { SyntheticTag } from '@qlan-ro/mainframe-types';
import type { StatusFilter } from '@/features/sessions/filter/apply-session-filters';
import type { SortMode } from '@/features/sessions/view-model/group-sessions';

interface SessionFiltersState {
  /** The filter menu's "Show" pick. Not persisted: it names a moment, not a preference. */
  statusFilter: StatusFilter;
  selectedTags: Set<string>;
  selectedSynthetic: Set<SyntheticTag>;
  /** Active sessions-list sort: drives arrangeSessions grouping/ordering. */
  sortMode: SortMode;
  setStatusFilter: (filter: StatusFilter) => void;
  toggleTag: (t: string) => void;
  toggleSynthetic: (s: SyntheticTag) => void;
  setSortMode: (mode: SortMode) => void;
  /** Drops the status and tag filters. */
  clearSessionFilters: () => void;
}

export const useSessionFilters = create<SessionFiltersState>((set) => ({
  statusFilter: 'all',
  selectedTags: new Set<string>(),
  selectedSynthetic: new Set<SyntheticTag>(),
  sortMode: 'recent',

  setSortMode: (mode) => set({ sortMode: mode }),

  setStatusFilter: (statusFilter) => set({ statusFilter }),

  toggleTag: (t) =>
    set((state) => {
      const next = new Set(state.selectedTags);
      if (next.has(t)) {
        next.delete(t);
      } else {
        next.add(t);
      }
      return { selectedTags: next };
    }),

  toggleSynthetic: (s) =>
    set((state) => {
      const next = new Set(state.selectedSynthetic);
      if (next.has(s)) {
        next.delete(s);
      } else {
        next.add(s);
      }
      return { selectedSynthetic: next };
    }),

  clearSessionFilters: () => set({ statusFilter: 'all', selectedTags: new Set(), selectedSynthetic: new Set() }),
}));
