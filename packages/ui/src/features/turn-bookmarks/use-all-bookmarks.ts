/** The bookmarks of every session, for as long as something is searched. */
import { useEffect, useState } from 'react';
import { apiBase, request } from '@/lib/api/http';
import { daemonWs } from '@/lib/daemon/ws-client';
import type { TurnBookmark } from './use-bookmarks';

export interface SessionBookmark extends TurnBookmark {
  chatId: string;
}

const NOTHING = { rows: [] as SessionBookmark[], busy: false, failed: false };

/** Newest first, and read again when one is added or removed. */
export function useAllBookmarks(port: number, searches: boolean, revision: number) {
  const [state, setState] = useState(NOTHING);
  useEffect(() => {
    if (!searches) return;
    let latest = {};
    const read = async () => {
      const asked = (latest = {});
      setState((s) => ({ ...s, busy: true }));
      const next = await request<SessionBookmark[]>('GET', `${apiBase(port)}/api/bookmarks`).then(
        (rows) => ({ rows, failed: false }),
        () => ({ failed: true }),
      );
      if (asked === latest) setState((s) => ({ ...s, ...next, busy: false }));
    };
    void read();
    const stop = daemonWs.onEvent((event) => {
      if (event.type === 'connection.ready' || event.type === 'chat.bookmarks_changed') void read();
    });
    return () => {
      latest = {};
      stop();
    };
  }, [port, searches, revision]);
  return searches ? state : NOTHING;
}
