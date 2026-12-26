import { useEffect, useMemo, useState } from 'react';
import { listChats } from '@/lib/api/chats';
import { chatToSessionItem, type SessionItem } from '../view-model/chat-to-thread-custom';
import { withoutTaskChats } from '../view-model/task-chats';
import { sessionListEpoch } from './list-load-state';

export function useSessionHistory(port: number | null, enabled: boolean, revision = 0) {
  return useHistoryResult(port, enabled, revision)?.rows;
}

export function useHistoryResult(port: number | null, enabled: boolean, revision = 0) {
  const epoch = sessionListEpoch();
  const query = useMemo(() => ({ port, enabled, epoch, revision }), [port, enabled, epoch, revision]);
  const [result, setResult] = useState<{ query: typeof query; rows?: SessionItem[]; failed?: boolean }>();
  if (result && !enabled) setResult(undefined);

  useEffect(() => {
    if (!query.enabled || query.port == null) return;
    let active = true;
    void listChats(query.port, { includeTemporary: true })
      .then((rows) => {
        if (active && query.epoch === sessionListEpoch()) {
          setResult({ query, rows: withoutTaskChats(rows.map(chatToSessionItem)) });
        }
      })
      .catch(() => {
        if (active) setResult({ query, failed: true });
      });
    return () => {
      active = false;
    };
  }, [query]);
  return result?.query === query ? result : undefined;
}
