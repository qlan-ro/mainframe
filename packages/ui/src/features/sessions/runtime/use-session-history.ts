import { useEffect, useState } from 'react';
import { listChats } from '@/lib/api/chats';
import { chatToSessionItem, type SessionItem } from '../view-model/chat-to-thread-custom';
import { withoutTaskChats } from '../view-model/task-chats';
import { sessionListEpoch } from './list-load-state';

export function useSessionHistory(port: number | null, enabled: boolean, revision = 0) {
  const [history, setHistory] = useState<SessionItem[]>();
  const epoch = sessionListEpoch();
  useEffect(() => {
    setHistory(undefined);
    if (!enabled || port == null) return;
    let active = true;
    void listChats(port, { includeTemporary: true })
      .then((rows) => {
        if (active && epoch === sessionListEpoch()) setHistory(withoutTaskChats(rows.map(chatToSessionItem)));
      })
      .catch(() => {
        if (active) console.warn('[sessions] Could not load earlier sessions');
      });
    return () => {
      active = false;
    };
  }, [enabled, epoch, port, revision]);
  return history;
}
