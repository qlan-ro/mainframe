/**
 * The chats opened in this run, the one on screen first. Stepping rotates the
 * list and never shortens it, so leaving a chat forgets nothing: its draft, its
 * running turn and its place in the session list all stay.
 *
 * Ids are the daemon's, or the local one of a draft that has none yet.
 */
import { create } from 'zustand';
import { findByChatId } from '@/features/chat/orchestration/use-session-items';
import { getDraftConfig } from '@/features/sessions/runtime/draft-config';
import type { ThreadListEntry } from '@/features/sessions/view-model/chat-to-thread-custom';

interface RecentChats {
  ids: readonly string[];
  /** Puts a chat in front. `localId` is what a sent draft was known by. */
  visit: (id: string, localId?: string) => void;
  /** Puts the chat being left behind all the others. */
  sendToBack: (id: string) => void;
}

export const useRecentChats = create<RecentChats>((set) => ({
  ids: [],
  visit: (id, localId) =>
    set((s) => {
      if (s.ids[0] === id && !s.ids.includes(localId ?? id, 1)) return s;
      return { ids: [id, ...s.ids.filter((other) => other !== id && other !== localId)] };
    }),
  sendToBack: (id) => set((s) => ({ ids: [...s.ids.filter((other) => other !== id), id] })),
}));

/**
 * The thread to switch to for a chat, or null when there is nothing to go back to: it was archived or
 * deleted, or it is a new session nothing was chosen for. A draft is not always in the thread list.
 */
function threadToOpen(items: readonly ThreadListEntry[], id: string): string | null {
  const item = findByChatId(items, id);
  if (item?.status === 'regular') return item.id;
  const isDraft = item == null || item.status === 'new';
  return isDraft && getDraftConfig(id) !== undefined ? id : null;
}

/** The chat one step back (1) or forward (-1) from the one on screen, as the thread list knows it. */
export function recentChat(
  ids: readonly string[],
  items: readonly ThreadListEntry[],
  activeId: string,
  direction: 1 | -1,
): string | null {
  const others = ids.filter((id) => id !== activeId);
  if (direction === -1) others.reverse();
  for (const id of others) {
    const thread = threadToOpen(items, id);
    if (thread != null) return thread;
  }
  return null;
}
