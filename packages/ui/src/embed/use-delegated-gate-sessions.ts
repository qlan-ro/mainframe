import { useEffect, useState } from 'react';
import { listChats } from '@/lib/api/chats';
import { daemonWs } from '@/lib/daemon/ws-client';
import { chatToThreadCustom, type SessionItem } from '@/features/sessions/view-model/chat-to-thread-custom';

export function useDelegatedGateSessions(port: number): readonly SessionItem[] {
  const [items, setItems] = useState<SessionItem[]>([]);
  useEffect(() => {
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
        if (!closed) setItems(chats.map((chat) => ({ id: chat.id, ...chatToThreadCustom(chat) })));
      } catch {
        if (!closed) console.warn('[transcript] Could not load delegated sessions');
      } finally {
        loading = false;
        if (dirty) schedule();
      }
    };
    const unsubscribe = daemonWs.onEvent((event) => {
      if (event.type === 'chat.created' || event.type === 'chat.updated' || event.type === 'chat.ended') {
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
  }, [port]);
  return items;
}
