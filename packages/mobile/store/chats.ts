import { setUnread } from '@qlan-ro/mainframe-client-core/sessions/view-model/session-unread';
import { create } from 'zustand';
import type { Chat as SharedChat, AdapterProcess, DelegatedTask, PermissionMode } from '@qlan-ro/mainframe-types';
import type { DisplayMessage } from '@qlan-ro/mainframe-types';
import type { PendingGate } from '../lib/acp/gate';
import type { HistoryView } from '../lib/acp/history';

// Mainframe #1058 added this after v2.16.0. Drop the extension when mobile pins the next types release.
type Chat = SharedChat & { effectivePermissionMode?: PermissionMode };

export type ChatRunState = 'running' | 'idle';

interface ChatsState {
  chats: Chat[];
  chatsLoaded: boolean;
  unread: Set<string>;
  listedAutomationIds: Set<string>;
  focusedChatId: string | null;
  focusChat: (id: string | null) => void;
  markUnread: (id: string) => void;
  messages: Map<string, DisplayMessage[]>;
  /** The open permission gate per chat, as delivered on the facade (rpc id + offered options). */
  pendingPermissions: Map<string, PendingGate>;
  /** Turn state from the facade's `state_update`; absent until the chat's first replay lands. */
  runStates: Map<string, ChatRunState>;
  /** Chats whose first replay has fully landed — drives the history spinner. */
  historyLoaded: Set<string>;
  /** What the daemon still holds above each chat's oldest loaded message, plus the older-page loader's progress. */
  history: Map<string, HistoryView>;
  processes: Map<string, AdapterProcess>;
  setChats: (chats: Chat[]) => void;
  addChat: (chat: Chat) => void;
  updateChat: (chat: Partial<Chat> & { id: string }) => void;
  /** Applies a daemon `chat.updated` snapshot: like `updateChat`, but a live-derived field it omits is cleared. */
  applyChatSnapshot: (chat: Chat) => void;
  removeChat: (id: string) => void;
  /** Folds a `delegated_task.updated` into the child chat's `delegation`. */
  applyDelegatedTask: (task: DelegatedTask) => void;
  setMessages: (chatId: string, messages: DisplayMessage[]) => void;
  setPendingGate: (chatId: string, gate: PendingGate | null) => void;
  clearPendingPermissions: () => void;
  setRunState: (chatId: string, state: ChatRunState) => void;
  markHistoryLoaded: (chatId: string) => void;
  setHistory: (chatId: string, history: HistoryView) => void;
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
const LIVE_SNAPSHOT_FIELDS = ['agentOutbox', 'delegatedWaiting', 'effectivePermissionMode'] as const;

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

export const useChatsStore = create<ChatsState>((set) => ({
  chats: [],
  chatsLoaded: false,
  unread: new Set<string>(),
  listedAutomationIds: new Set<string>(),
  focusedChatId: null,
  focusChat: (id) =>
    set((s) => ({
      focusedChatId: id,
      unread: id == null ? s.unread : setUnread(s.unread, id, false),
    })),
  markUnread: (id) =>
    set((s) => {
      const chat = s.chats.find((item) => item.id === id);
      if (s.focusedChatId === id || (chat?.temporary && chat.parentChatId != null)) return s;
      return { unread: setUnread(s.unread, id, true) };
    }),
  messages: new Map(),
  pendingPermissions: new Map(),
  runStates: new Map(),
  historyLoaded: new Set(),
  history: new Map(),
  processes: new Map(),

  setChats: (chats) =>
    set({
      chats,
      chatsLoaded: true,
      listedAutomationIds: new Set(chats.filter((chat) => chat.automationRunId != null).map((chat) => chat.id)),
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
    set((s) => {
      const historyLoaded = new Set(s.historyLoaded);
      historyLoaded.delete(id);
      return {
        chats: s.chats.filter((c) => c.id !== id),
        messages: without(s.messages, id),
        pendingPermissions: without(s.pendingPermissions, id),
        runStates: without(s.runStates, id),
        historyLoaded,
        history: without(s.history, id),
        processes: without(s.processes, id),
      };
    }),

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

  setMessages: (chatId, messages) => set((s) => ({ messages: new Map(s.messages).set(chatId, messages) })),

  setPendingGate: (chatId, gate) =>
    set((s) => ({
      pendingPermissions: gate
        ? new Map(s.pendingPermissions).set(chatId, gate)
        : without(s.pendingPermissions, chatId),
    })),

  clearPendingPermissions: () => set({ pendingPermissions: new Map() }),

  setRunState: (chatId, state) => set((s) => ({ runStates: new Map(s.runStates).set(chatId, state) })),

  markHistoryLoaded: (chatId) =>
    set((s) => (s.historyLoaded.has(chatId) ? s : { historyLoaded: new Set(s.historyLoaded).add(chatId) })),

  setHistory: (chatId, history) => set((s) => ({ history: new Map(s.history).set(chatId, history) })),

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
    chats: [] as Chat[],
    chatsLoaded: false,
    focusedChatId: null,
    unread: new Set<string>(),
    listedAutomationIds: new Set<string>(),
    messages: new Map<string, DisplayMessage[]>(),
    pendingPermissions: new Map<string, PendingGate>(),
    runStates: new Map<string, ChatRunState>(),
    historyLoaded: new Set<string>(),
    history: new Map<string, HistoryView>(),
    processes: new Map<string, AdapterProcess>(),
  };
}
