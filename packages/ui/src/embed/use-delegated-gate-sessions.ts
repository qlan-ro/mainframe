import { useEffect, useState } from 'react';
import type { Chat } from '@qlan-ro/mainframe-types';
import { listChats } from '@/lib/api/chats';
import { daemonWs } from '@/lib/daemon/ws-client';
import { chatToThreadCustom, type SessionItem } from '@/features/sessions/view-model/chat-to-thread-custom';

/** The chat a request of this one shows in. */
const shownIn = ({ parentChatId, askedByChatId }: Chat) => parentChatId ?? askedByChatId;

function descendantIds(chats: Awaited<ReturnType<typeof listChats>>, rootId: string): Set<string> {
  const children = new Map<string, string[]>();
  for (const chat of chats) {
    const parent = shownIn(chat);
    if (!parent) continue;
    const siblings = children.get(parent) ?? [];
    siblings.push(chat.id);
    children.set(parent, siblings);
  }
  const visited = new Set([rootId]);
  for (const id of visited) {
    for (const child of children.get(id) ?? []) visited.add(child);
  }
  visited.delete(rootId);
  return visited;
}

function subscribeToGateEvents(track: (id: string, parentId?: string) => void, refresh: () => void) {
  const unsubscribe = daemonWs.onEvent((event) => {
    if (event.type === 'chat.ended') track(event.chatId);
    if (event.type === 'chat.created' || event.type === 'chat.updated') {
      track(event.chat.id, shownIn(event.chat));
    }
  });
  const unsubscribeConnection = daemonWs.subscribeConnection(() => {
    if (daemonWs.connected) refresh();
  });
  return () => {
    unsubscribe();
    unsubscribeConnection();
  };
}

function subscribeToGateSessions(port: number, rootId: string, setItems: (items: SessionItem[]) => void) {
  let descendants = new Set<string>();
  let closed = false;
  let loading = false;
  let dirty = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const pending = new Map<string, string | undefined>();
  const matches = (id: string, parentId?: string) =>
    descendants.has(id) || (parentId !== undefined && (parentId === rootId || descendants.has(parentId)));
  const schedule = () => {
    dirty = true;
    if (closed || loading || timer !== undefined) return;
    timer = setTimeout(() => {
      timer = undefined;
      void load();
    }, 150);
  };
  const load = async () => {
    loading = true;
    dirty = false;
    try {
      const chats = await listChats(port, { includeTemporary: true, descendants: rootId });
      if (closed) return;
      descendants = descendantIds(chats, rootId);
      if ([...pending].some(([id, parentId]) => matches(id, parentId))) schedule();
      setItems(chats.map((chat) => ({ id: chat.id, ...chatToThreadCustom(chat) })));
    } catch {
      if (!closed) console.warn('[transcript] Could not load delegated sessions');
    } finally {
      pending.clear();
      loading = false;
      if (dirty) schedule();
    }
  };
  const unsubscribe = subscribeToGateEvents((id, parentId) => {
    if (id === rootId) return;
    if (matches(id, parentId)) {
      descendants.add(id);
      schedule();
    } else if (loading) {
      pending.set(id, parentId ?? pending.get(id));
    }
  }, schedule);
  void load();
  return () => {
    closed = true;
    clearTimeout(timer);
    unsubscribe();
  };
}

export function useDelegatedGateSessions(port: number, rootId: string): readonly SessionItem[] {
  const [items, setItems] = useState<SessionItem[]>([]);
  useEffect(() => subscribeToGateSessions(port, rootId, setItems), [port, rootId]);
  return items;
}
