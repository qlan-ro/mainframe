import { useEffect, useState } from 'react';
import { listChats } from '@/lib/api/chats';
import { daemonWs } from '@/lib/daemon/ws-client';
import { chatToThreadCustom, type SessionItem } from '@/features/sessions/view-model/chat-to-thread-custom';

function descendantIds(chats: Awaited<ReturnType<typeof listChats>>, rootId: string): Set<string> {
  const children = new Map<string, string[]>();
  for (const { id, parentChatId } of chats) {
    if (!parentChatId) continue;
    const siblings = children.get(parentChatId) ?? [];
    siblings.push(id);
    children.set(parentChatId, siblings);
  }
  const visited = new Set([rootId]);
  for (const id of visited) {
    for (const child of children.get(id) ?? []) visited.add(child);
  }
  visited.delete(rootId);
  return visited;
}

export function useDelegatedGateSessions(port: number, rootId: string): readonly SessionItem[] {
  const [items, setItems] = useState<SessionItem[]>([]);
  useEffect(() => {
    let descendants = new Set<string>();
    let closed = false;
    let loading = false;
    let dirty = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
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
        const chats = await listChats(port, { includeTemporary: true });
        if (closed) return;
        descendants = descendantIds(chats, rootId);
        setItems(chats.map((chat) => ({ id: chat.id, ...chatToThreadCustom(chat) })));
      } catch {
        if (!closed) console.warn('[transcript] Could not load delegated sessions');
      } finally {
        loading = false;
        if (dirty) schedule();
      }
    };
    const unsubscribe = daemonWs.onEvent((event) => {
      if (event.type === 'chat.ended' && descendants.has(event.chatId)) schedule();
      if (event.type !== 'chat.created' && event.type !== 'chat.updated') return;
      const { id, parentChatId } = event.chat;
      if (descendants.has(id) || (parentChatId && (parentChatId === rootId || descendants.has(parentChatId)))) {
        descendants.add(id);
        schedule();
      }
    });
    const unsubscribeConnection = daemonWs.subscribeConnection(() => {
      if (daemonWs.connected) schedule();
    });
    void load();
    return () => {
      closed = true;
      clearTimeout(timer);
      unsubscribe();
      unsubscribeConnection();
    };
  }, [port, rootId]);
  return items;
}
