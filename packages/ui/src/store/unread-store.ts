/**
 * Client-side unread tracking. No server concept exists for unread.
 * markUnread is called by session-list-router on chat.notification and on a
 * waiting chat.updated (a raised gate); clearUnread is called on thread
 * activate.
 */
import { create } from 'zustand';
import { setUnread } from '@qlan-ro/mainframe-client-core/sessions/view-model/session-unread';

interface Outcome {
  failed: boolean;
  preview?: string;
}
interface UnreadState {
  outcomes: Map<string, Outcome>;
  outcome: (id: string, value?: Outcome) => void;
  unread: Set<string>;
  markUnread: (id: string) => void;
  clearUnread: (id: string) => void;
  isUnread: (id: string) => boolean;
}

export const useUnreadStore = create<UnreadState>((set, get) => ({
  unread: new Set<string>(),
  outcomes: new Map(),
  outcome: (id, value) =>
    set((state) => {
      if (!value && !state.outcomes.has(id)) return state;
      const outcomes = new Map(state.outcomes);
      if (value) outcomes.set(id, value);
      else outcomes.delete(id);
      return { outcomes };
    }),

  markUnread: (id) =>
    set((state) => {
      const unread = setUnread(state.unread, id, true);
      return unread === state.unread ? state : { unread };
    }),

  clearUnread: (id) =>
    set((state) => {
      const unread = setUnread(state.unread, id, false);
      return unread === state.unread ? state : { unread };
    }),

  isUnread: (id) => get().unread.has(id),
}));
