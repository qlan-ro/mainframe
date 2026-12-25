import { isSideChat } from '@qlan-ro/mainframe-client-core/side-band/session-events';
import { setUnread } from '@qlan-ro/mainframe-client-core/sessions/view-model/session-unread';
import { create } from 'zustand';
import type { Chat, AdapterProcess, DelegatedTask } from '@qlan-ro/mainframe-types';

interface ChatsState {
  limit: number;
  chats: Chat[];
  chatsLoaded: boolean;
  /** The last read failed and there is no earlier list to keep. */
  chatsFailed: boolean;
  unread: Set<string>;
  seenFailures: Map<string, string>;
  listedAutomationIds: Set<string>;
  focusedChatId: string | null;
  focusChat: (id: string | null) => void;
  markUnread: (id: string) => void;
  processes: Map<string, AdapterProcess>;
  setChats: (chats: Chat[], focused?: string | null) => void;
  addChat: (chat: Chat) => void;
  updateChat: (chat: Partial<Chat> & { id: string }) => void;
  /** Applies a daemon `chat.updated` snapshot: like `updateChat`, but a live-derived field it omits is cleared. */
  applyChatSnapshot: (chat: Chat) => void;
  removeChat: (id: string) => void;
  /** Folds a `delegated_task.updated` into the child chat's `delegation`. */
  applyDelegatedTask: (task: DelegatedTask) => void;
  setProcess: (chatId: string, process: AdapterProcess) => void;
  updateProcessStatus: (processId: string, status: string) => void;
  removeProcess: (chatId: string) => void;
}

/**
 * Fields the daemon recomputes on every `chat.created`/`chat.updated` and leaves out of the JSON
 * when empty (`skip_serializing_if`), so an absent key in a snapshot means "now empty", not
 * "unchanged". `delegation` is deliberately not here: it is read from the stored task row, not
 * derived per event, so a snapshot without it says nothing about whether the task still exists.
 */
const LIVE_SNAPSHOT_FIELDS = [
  'failedAt',
  'waitingReason',
  'requiresFullReview',
  'agentOutbox',
  'delegatedWaiting',
  'decisionWaiting',
  'computerWaiting',
  'effectivePermissionMode',
  'sessionEffort',
  'missingDirectoryPath',
  'missingInputFolders',
] as const;

function mergeSnapshot(current: Chat, snapshot: Chat): Chat {
  const next = { ...current, ...snapshot } as Chat & Record<string, unknown>;
  for (const key of LIVE_SNAPSHOT_FIELDS) {
    if (snapshot[key as keyof Chat] === undefined) delete next[key];
  }
  return next;
}

/** Applies `merge` to the chat with `id` and moves it to the top of the list, as the daemon's recency order does. */
function mergeAndRaise(chats: Chat[], id: string, merge: (current: Chat) => Chat): Chat[] {
  const next = chats.map((c) => (c.id === id ? merge(c) : c));
  const idx = next.findIndex((c) => c.id === id);
  if (idx > 0) {
    const [chat] = next.splice(idx, 1);
    next.unshift(chat!);
  }
  return next;
}

function without<K, V>(map: Map<K, V>, key: K): Map<K, V> {
  const next = new Map(map);
  next.delete(key);
  return next;
}

function rememberFailure(s: ChatsState, id: string | null) {
  const chat = s.chats.find((item) => item.id === id);
  if (!chat || !('failedAt' in chat) || typeof chat.failedAt !== 'string') return s.seenFailures;
  return new Map(s.seenFailures).set(chat.id, chat.failedAt);
}

export const useChatsStore = create<ChatsState>((set) => ({
  limit: 100,
  chats: [],
  chatsLoaded: false,
  chatsFailed: false,
  unread: new Set<string>(),
  seenFailures: new Map<string, string>(),
  listedAutomationIds: new Set<string>(),
  focusedChatId: null,
  focusChat: (id) =>
    set((s) => ({
      focusedChatId: id,
      seenFailures: rememberFailure(s, id ?? s.focusedChatId),
      unread: id == null ? s.unread : setUnread(s.unread, id, false),
    })),
  markUnread: (id) =>
    set((s) => {
      const chat = s.chats.find((item) => item.id === id);
      if (s.focusedChatId === id || (chat && isSideChat(chat))) return s;
      return { unread: setUnread(s.unread, id, true) };
    }),
  processes: new Map(),

  setChats: (chats, focused) =>
    set({
      chats,
      chatsLoaded: true,
      chatsFailed: false,
      listedAutomationIds: new Set(
        chats
          .filter((chat) => chat.automationRunId != null && chat.id !== focused && !chat.delegation)
          .map((chat) => chat.id),
      ),
    }),

  addChat: (chat) =>
    set((s) => {
      if (s.chats.some((c) => c.id === chat.id)) return s;
      return { chats: [chat, ...s.chats] };
    }),

  updateChat: (update) => set((s) => ({ chats: mergeAndRaise(s.chats, update.id, (c) => ({ ...c, ...update })) })),

  applyChatSnapshot: (snapshot) =>
    set((s) => ({ chats: mergeAndRaise(s.chats, snapshot.id, (c) => mergeSnapshot(c, snapshot)) })),

  removeChat: (id) =>
    set((s) => ({
      chats: s.chats.filter((c) => c.id !== id),
      processes: without(s.processes, id),
    })),

  applyDelegatedTask: (task) =>
    set((s) => {
      if (!s.chats.some((c) => c.id === task.childChatId)) return s;
      return {
        chats: s.chats.map((c) =>
          c.id === task.childChatId
            ? { ...c, delegation: { taskId: task.id, role: task.role, status: task.status } }
            : c,
        ),
      };
    }),

  setProcess: (chatId, process) => set((s) => ({ processes: new Map(s.processes).set(chatId, process) })),

  updateProcessStatus: (processId, status) =>
    set((s) => {
      const processes = new Map(s.processes);
      for (const [chatId, proc] of processes) {
        if (proc.id === processId) {
          processes.set(chatId, { ...proc, status: status as AdapterProcess['status'] });
          break;
        }
      }
      return { processes };
    }),

  removeProcess: (chatId) => set((s) => ({ processes: without(s.processes, chatId) })),
}));

/** The store slice a server switch wipes — every per-chat map plus the chat list. */
export function emptyChatsState() {
  return {
    limit: 100,
    chats: [] as Chat[],
    chatsLoaded: false,
    chatsFailed: false,
    focusedChatId: null,
    unread: new Set<string>(),
    seenFailures: new Map<string, string>(),
    listedAutomationIds: new Set<string>(),
    processes: new Map<string, AdapterProcess>(),
  };
}
