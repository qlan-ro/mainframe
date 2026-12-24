import { chatToThreadCustom } from '@qlan-ro/mainframe-client-core/sessions/view-model/chat-to-thread-custom';
import { becameUnread } from '@qlan-ro/mainframe-client-core/sessions/view-model/session-unread';
import type { Chat } from '@qlan-ro/mainframe-types';
import { useChatsStore } from '../store/chats';
import { useServersStore } from '../store/servers';
import { getChats } from './api';

let request = 0;
let atReconnect: Chat[] = [];

/** Keeps the list as it is when the socket comes back: no event told what happened before that. */
export function noteReconnect(): void {
  atReconnect = useChatsStore.getState().chats;
}

function markMissed(before: Chat[], now: Chat[]): void {
  const held = new Map(before.map((chat) => [chat.id, chat]));
  const { markUnread } = useChatsStore.getState();
  for (const chat of now) {
    const was = held.get(chat.id);
    if (was && becameUnread(chatToThreadCustom(was).custom, chatToThreadCustom(chat).custom)) markUnread(chat.id);
  }
}

export async function refreshChatWindow(current = () => true) {
  const token = ++request;
  const held = atReconnect;
  const server = useServersStore.getState().activeId;
  const { limit, focusedChatId, chats } = useChatsStore.getState();
  const result = await getChats(limit, focusedChatId);
  if (!current() || request !== token || useServersStore.getState().activeId !== server) return;
  const before = new Map(chats.map((chat) => [chat.id, chat]));
  const live = useChatsStore.getState();
  const changed = new Map(live.chats.filter((chat) => before.get(chat.id) !== chat).map((chat) => [chat.id, chat]));
  const rows = result.map((chat) => changed.get(chat.id) ?? chat);
  const known = new Set(rows.map((chat) => chat.id));
  for (const chat of changed.values()) if (!known.has(chat.id) && !before.has(chat.id)) rows.push(chat);
  live.setChats(rows, focusedChatId);
  if (atReconnect === held) atReconnect = [];
  markMissed(held, result);
}
