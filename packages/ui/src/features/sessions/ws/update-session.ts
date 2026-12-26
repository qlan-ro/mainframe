import type { useAui } from '@assistant-ui/react';
import type { Chat } from '@qlan-ro/mainframe-types';
import { becameUnread } from '@qlan-ro/mainframe-client-core/sessions/view-model/session-unread';
import { threadIndex } from '@qlan-ro/mainframe-client-core/sessions/view-model/thread-index';
import { listChats } from '@/lib/api/chats';
import { sessionListEpoch, type ListOutcome } from '../runtime/list-load-state';
import { sessionRows, type SessionRow } from '../runtime/session-rows';
import { chatToThreadCustom, type SessionCustom } from '../view-model/chat-to-thread-custom';
import { isSideChat, recordSideChatsFromList } from '../../side-chat/side-chat-ids';
import { sameData } from '../view-model/same-data';
import { namedChats } from './named-chats';
import { removeLocalRow } from './use-ghost-chat-prune';

type Threads = ReturnType<typeof useAui>['threads'];
type Entry = ReturnType<Threads['getState']>['threadItems'][number];

/** An event's chat comes from the running session, which does not know what was stored past it. */
function withKept(chat: Chat, entry: Entry | undefined): Chat {
  const row = entry?.custom as unknown as SessionCustom | undefined;
  if (!row) return chat;
  const incoming = chat.detectedPrs ?? [];
  const created = new Map(incoming.filter((pr) => pr.source === 'created').map((pr) => [pr.url, pr]));
  const known = new Set(row.detectedPrs.map((pr) => pr.url));
  return {
    ...chat,
    delegation: chat.delegation ?? row.delegation,
    detectedPrs: [
      ...row.detectedPrs.map((pr) => created.get(pr.url) ?? pr),
      ...incoming.filter((pr) => !known.has(pr.url)),
    ],
  };
}

function toRow(chat: Chat, entry: Entry | undefined): SessionRow {
  const next = chatToThreadCustom(withKept(chat, entry));
  const hidden = chat.automationRunId != null || entry?.custom?.hiddenAutomationChat === true;
  const custom = { ...next.custom, ...(hidden && { hiddenAutomationChat: true }) };
  return { ...next, custom: entry?.custom && sameData(entry.custom, custom) ? entry.custom : custom };
}

/** Applies the row in place, or returns it when only the list itself can take it. */
function applyRow(threads: Threads, entry: Entry | undefined, row: SessionRow): SessionRow | undefined {
  if (!entry || entry.status !== row.status || entry.title !== row.title) return row;
  sessionRows.patch(row.remoteId, { custom: row.custom });
  if (entry.custom !== row.custom) threads.item({ id: entry.id }).updateCustom(row.custom);
  return undefined;
}

/** The rows by their chat's id. A chat created in this run keeps the local id its draft had. */
function entriesOf(threads: Threads): { get: (chatId: string) => Entry | undefined } {
  const { byId, byRemote } = threadIndex(threads.getState().threadItems);
  return { get: (chatId) => byId.get(chatId) ?? byRemote.get(chatId) };
}

/** The row of an updated chat, or the chats to read when the list has no row for it. */
function updated(threads: Threads, chat: Chat, buffered: boolean): { place?: SessionRow; read?: string[] } {
  const entries = entriesOf(threads);
  const entry = entries.get(chat.id);
  if (entry) {
    const row = toRow(chat, entry);
    const [held, next] = [entry.custom?.updatedAt, row.custom?.updatedAt];
    if (buffered && typeof held === 'number' && typeof next === 'number' && held > next) return {};
    return { place: applyRow(threads, entry, row) };
  }
  if (chat.automationRunId || chat.delegation) return {};
  if (chat.parentChatId && isSideChat(chat)) {
    const parent = entries.get(chat.parentChatId)?.custom;
    // A daemon that names the side chat's last change sends the parent itself.
    if (parent?.sideChatId === chat.id && parent.sideChatUpdatedAt) return {};
    const waiting = chat.displayStatus === 'waiting' || !!chat.computerWaiting;
    const running = chat.displayStatus === 'working' || !!chat.isRunning;
    const same =
      parent?.sideChatId === chat.id && parent.sideChatWaiting === waiting && !!parent.sideChatRunning === running;
    return same ? {} : { read: [chat.parentChatId] };
  }
  return { read: [chat.id] };
}

interface Named {
  ids: string[];
  chats: Chat[];
  newer: ReadonlySet<string>;
}

function applyNamed(threads: Threads, { ids, chats, newer }: Named, place: (rows: SessionRow[]) => void): void {
  recordSideChatsFromList(chats);
  const entries = entriesOf(threads);
  const asked = new Set(ids);
  const answered = new Set(chats.map((chat) => chat.id));
  const rows = chats.flatMap((chat) => {
    if (newer.has(chat.id)) return [];
    const entry = entries.get(chat.id);
    // The list holds neither of these on their own account; a parent is here for its task.
    const unlisted = chat.status === 'archived' || (chat.automationRunId != null && chat.delegation == null);
    if (!entry && asked.has(chat.id) && unlisted) return [];
    return applyRow(threads, entry, toRow(chat, entry)) ?? [];
  });
  const gone = ids.filter((id) => !newer.has(id) && !answered.has(id) && entries.get(id));
  sessionRows.drop(gone);
  // A reload takes every row it no longer lists, except the open one.
  const open = gone.find((id) => entries.get(id)?.id === threads.getState().mainThreadId);
  if (open) void removeLocalRow(threads, threads.getState().mainThreadId, open);
  if (rows.length + gone.length > 0) place(rows);
}

/** Lets the list take rows it can only get from `adapter.list()`. */
function placeRows(threads: Threads, rows: readonly SessionRow[]): void {
  sessionRows.put(rows);
  sessionRows.serve();
  void threads.reload();
}

function readNamed(threads: Threads, port: number, reload: () => Promise<ListOutcome>) {
  return namedChats<{ chats: Chat[]; epoch: number }>({
    ready: () => !threads.getState().isLoading,
    read: async (ids) => {
      const epoch = sessionListEpoch();
      return { epoch, chats: await listChats(port, { ids, includeTemporary: true }) };
    },
    apply: (ids, { chats, epoch }, newer) => {
      if (epoch === sessionListEpoch()) applyNamed(threads, { ids, chats, newer }, (rows) => placeRows(threads, rows));
    },
    readAll: reload,
  });
}

type Rows = ReadonlyMap<string, SessionRow>;

const customOf = (row: SessionRow | undefined) => row?.custom as unknown as SessionCustom | undefined;

/** Reads the list again after an outage. No event told what happened meanwhile, so the rows before it do. */
async function catchUp(
  before: Rows,
  reload: () => Promise<ListOutcome>,
  onMissed: (chatId: string) => void,
): Promise<void> {
  if ((await reload()) !== 'refreshed') return;
  for (const [id, row] of sessionRows.all()) {
    const [was, now] = [customOf(before.get(id)), customOf(row)];
    if (was && now && becameUnread(was, now)) onMissed(id);
  }
}

export function sessionUpdates(
  threads: Threads,
  port: number,
  reload: () => Promise<ListOutcome>,
  onMissed: (chatId: string) => void,
) {
  const pending = new Map<string, Chat>();
  let atReconnect: Rows | null = null;

  const names = readNamed(threads, port, reload);
  const update = (chat: Chat, buffered = false): SessionRow | undefined => {
    const { place: row, read } = updated(threads, chat, buffered);
    if (read) void names.request(read);
    return row;
  };

  return {
    named: names.request,
    receive(chat: Chat) {
      names.overtake(chat.id);
      if (threads.getState().isLoading) {
        pending.set(chat.id, chat);
        return;
      }
      pending.delete(chat.id);
      const row = update(chat);
      if (row) placeRows(threads, [row]);
    },
    reconnect() {
      if (threads.getState().isLoading) atReconnect = sessionRows.all();
      else void catchUp(sessionRows.all(), reload, onMissed);
    },
    flush() {
      if (threads.getState().isLoading) return;
      const chats = [...pending.values()];
      pending.clear();
      const rows = chats.flatMap((chat) => update(chat, true) ?? []);
      if (atReconnect) {
        void catchUp(atReconnect, reload, onMissed);
        atReconnect = null;
      } else if (rows.length > 0) placeRows(threads, rows);
      names.resume();
    },
    dispose: names.dispose,
  };
}
