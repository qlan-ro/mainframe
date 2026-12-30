import { useChatsStore } from '../store/chats';
import { useServersStore } from '../store/servers';
import { getChats } from './api';

let request = 0;

export async function refreshChatWindow(current = () => true) {
  const token = ++request;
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
}
