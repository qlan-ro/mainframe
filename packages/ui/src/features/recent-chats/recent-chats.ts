/**
 * The chats opened in this run on any worker, the one on screen first. Stepping
 * rotates the list and never shortens it, so leaving a chat forgets nothing: its
 * draft, its running turn and its place in the session list all stay.
 */
import { create } from 'zustand';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { findByChatId } from '@/features/chat/orchestration/use-session-items';
import { getDraftConfig } from '@/features/sessions/runtime/draft-config';
import type { SessionRef } from '@/features/sessions/navigation-turn';
import { onlineSession } from '@/features/sessions/runtime/worker-sessions';
import { activeSessionCustom, type ThreadListEntry } from '@/features/sessions/view-model/chat-to-thread-custom';
import { isReplaced } from '@/features/sessions/view-model/task-chats';

export interface RecentChat {
  workerId: string;
  /** The worker's id for the chat, or the local one of a draft that has none yet. */
  id: string;
}

interface RecentChats {
  chats: readonly RecentChat[];
  /** Puts a chat of the active worker in front. `localId` is what a sent draft was known by. */
  visit: (id: string, localId?: string) => void;
  /** Puts the chat being left behind all the others. */
  sendToBack: (chat: RecentChat) => void;
}

const same = (a: RecentChat, b: RecentChat) => a.workerId === b.workerId && a.id === b.id;

export const useRecentChats = create<RecentChats>((set) => ({
  chats: [],
  visit: (id, localId = id) =>
    set((s) => {
      const chat = { workerId: getActiveDaemon().id, id };
      const others = s.chats.filter((other) => !same(other, chat) && !same(other, { ...chat, id: localId }));
      if (s.chats[0] && same(s.chats[0], chat) && others.length === s.chats.length - 1) return s;
      return { chats: [chat, ...others] };
    }),
  sendToBack: (chat) => set((s) => ({ chats: [...s.chats.filter((other) => !same(other, chat)), chat] })),
}));

/** The chats opened in this run on one worker, the latest first. */
export const recentIds = (workerId = getActiveDaemon().id) =>
  useRecentChats.getState().chats.flatMap((chat) => (chat.workerId === workerId ? [chat.id] : []));

/**
 * The thread to switch to for a chat, or null when there is nothing to go back to: it was archived or
 * deleted, it moved to another worker, or it is a new session nothing was chosen for. A draft is not always in the thread list.
 */
function threadToOpen(items: readonly ThreadListEntry[], id: string): string | null {
  const item = findByChatId(items, id);
  const custom = activeSessionCustom(item, items);
  if (custom && isReplaced(custom)) return null;
  if (item?.status === 'regular') return item.id;
  const isDraft = item == null || item.status === 'new';
  return isDraft && getDraftConfig(id) !== undefined ? id : null;
}

/** What each kind of chat needs to come back on screen. */
export type RecentTarget = { thread: string } | { session: SessionRef };

/** The chat one step back (1) or forward (-1) from `from` that can still be opened. */
export function recentChat(
  chats: readonly RecentChat[],
  items: readonly ThreadListEntry[],
  from: RecentChat,
  direction: 1 | -1,
): RecentTarget | null {
  const active = getActiveDaemon().id;
  const others = chats.filter((chat) => !same(chat, from));
  if (direction === -1) others.reverse();
  for (const { workerId, id } of others) {
    if (workerId === active) {
      const thread = threadToOpen(items, id);
      if (thread != null) return { thread };
    } else {
      const session = onlineSession(workerId, id);
      if (session) return { session };
    }
  }
  return null;
}
