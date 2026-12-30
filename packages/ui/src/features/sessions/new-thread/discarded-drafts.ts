/**
 * discarded-drafts — marks a reused `__LOCALID_*` slot as explicitly cleared
 * (discarded via ✕ or reopened unpicked via global New session) so
 * `useActiveIdentity` does not bridge the previous draft's project scope on
 * that slot.
 *
 * Rescoping or initializing a draft clears this marker for the reused local id.
 */
import { create } from 'zustand';

interface DiscardedDraftState {
  readonly ids: ReadonlySet<string>;
  mark: (localId: string) => void;
  clear: (localId: string) => void;
}

export const useDiscardedDraftStore = create<DiscardedDraftState>((set) => ({
  ids: new Set<string>(),
  mark: (localId) =>
    set((s) => {
      if (s.ids.has(localId)) return s; // stable ref — no churn
      const next = new Set(s.ids);
      next.add(localId);
      return { ids: next };
    }),
  clear: (localId) =>
    set((s) => {
      if (!s.ids.has(localId)) return s; // stable ref — no churn
      const next = new Set(s.ids);
      next.delete(localId);
      return { ids: next };
    }),
}));

// Imperative wrappers — mirrors draft-config.ts / new-thread-ready-store.ts:
// onDiscard and the auto-config effect both call these synchronously, outside
// of a render, so they read/write the store's getState() directly.
export const markDraftDiscarded = (localId: string): void => useDiscardedDraftStore.getState().mark(localId);
export const isDraftDiscarded = (localId: string): boolean => useDiscardedDraftStore.getState().ids.has(localId);
export const clearDraftDiscarded = (localId: string): void => useDiscardedDraftStore.getState().clear(localId);
