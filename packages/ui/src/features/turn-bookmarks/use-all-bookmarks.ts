/** The bookmarks of many sessions. The daemon answers for one session at a time, so each is asked once and kept. */
import { useEffect, useState } from 'react';
import { apiBase, request } from '@/lib/api/http';
import { daemonWs } from '@/lib/daemon/ws-client';
import type { TurnBookmark } from './use-bookmarks';

const AT_ONCE = 8;
const TYPING_PAUSE_MS = 200;

const kept = new Map<string, TurnBookmark[]>();
let watching = false;
/** Raised by every change, so that an answer asked for before it is not kept. */
let changes = 0;

const urlOf = (port: number, chatId: string) => `${apiBase(port)}/api/chats/${encodeURIComponent(chatId)}/bookmarks`;

function watchChanges(): void {
  if (watching) return;
  watching = true;
  daemonWs.onEvent((event) => {
    if (event.type !== 'connection.ready' && event.type !== 'chat.bookmarks_changed') return;
    changes++;
    if (event.type === 'connection.ready') return kept.clear();
    for (const url of kept.keys()) if (url.endsWith(`/${encodeURIComponent(event.chatId)}/bookmarks`)) kept.delete(url);
  });
}

async function readAll(urls: string[], isCurrent: () => boolean, progress: () => void): Promise<number> {
  const left = urls.filter((url) => !kept.has(url));
  let failed = 0;
  const work = async () => {
    for (let url = left.shift(); url && isCurrent(); url = left.shift()) {
      try {
        const asked = changes;
        const rows = await request<TurnBookmark[]>('GET', url);
        if (asked !== changes) {
          left.push(url);
          continue;
        }
        kept.set(url, rows);
        if (rows.length > 0 && isCurrent()) progress();
      } catch {
        failed++;
      }
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  return failed;
}

export interface SessionBookmark extends TurnBookmark {
  chatId: string;
}

const keptOf = (port: number, chatIds: readonly string[]): SessionBookmark[] =>
  chatIds
    .flatMap((chatId) => (kept.get(urlOf(port, chatId)) ?? []).map((row) => ({ ...row, chatId })))
    .sort((a, b) => b.turnTime - a.turnTime);

const NOTHING = { rows: [] as SessionBookmark[], busy: false, failed: 0 };

/** Newest first, filling in as sessions answer. `chatIds`: undefined while nothing is searched. */
export function useAllBookmarks(port: number, chatIds: readonly string[] | undefined, revision: number) {
  const [state, setState] = useState(NOTHING);
  useEffect(() => {
    if (!chatIds) return;
    watchChanges();
    let current = true;
    const show = (busy: boolean, failed = 0) => {
      if (current) setState({ rows: keptOf(port, chatIds), busy, failed });
    };
    const timer = setTimeout(async () => {
      show(true);
      const urls = chatIds.map((id) => urlOf(port, id));
      const failed = await readAll(
        urls,
        () => current,
        () => show(true),
      );
      show(false, failed);
    }, TYPING_PAUSE_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [port, chatIds, revision]);
  return chatIds ? state : NOTHING;
}
