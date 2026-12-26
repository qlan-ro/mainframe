import { errorMessage } from '@/lib/error-message';
import { useCallback, useSyncExternalStore } from 'react';
import { useKnownDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { useAfterFirstPaint } from '@/lib/after-first-paint';
import { apiBase, request, requestEmpty } from '@/lib/api/http';
import { daemonWs } from '@/lib/daemon/ws-client';
import { mfToast } from '@/lib/toast';

export interface TurnBookmark {
  messageId: string;
  excerpt: string;
  turnTime: number;
}

const INITIAL_RETRY_DELAY_MS = 500;

const entries = new Map<string, BookmarkSession>();
const empty = { rows: [] as TurnBookmark[], ready: false, pending: new Set<string>() };
type Snapshot = typeof empty;

class BookmarkSession {
  snapshot: Snapshot = empty;
  listeners = new Set<() => void>();
  private retryTimer?: ReturnType<typeof setTimeout>;
  private revision = 0;
  private unsubscribe?: () => void;

  constructor(
    private url: string,
    private chatId: string,
  ) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    if (this.listeners.size === 1) {
      entries.set(this.url, this);
      this.unsubscribe = daemonWs.onEvent((event) => {
        if (
          event.type === 'connection.ready' ||
          (event.type === 'chat.bookmarks_changed' && event.chatId === this.chatId)
        )
          void this.refresh();
      });
      void this.refresh();
    }
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) {
        this.unsubscribe?.();
        clearTimeout(this.retryTimer);
        this.revision++;
        if (entries.get(this.url) === this) entries.delete(this.url);
      }
    };
  };

  private update(patch: Partial<Snapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    this.listeners.forEach((listener) => listener());
  }

  private async refresh(canRetry = true) {
    clearTimeout(this.retryTimer);
    const revision = ++this.revision;
    try {
      const rows = await request<TurnBookmark[]>('GET', this.url);
      if (revision === this.revision) this.update({ rows, ready: true });
    } catch {
      if (canRetry && revision === this.revision && !this.snapshot.ready) {
        this.retryTimer = setTimeout(() => void this.refresh(false), INITIAL_RETRY_DELAY_MS);
      }
    }
  }

  async change(bookmark: TurnBookmark, save: boolean) {
    const id = bookmark.messageId;
    if (this.snapshot.pending.has(id)) return;
    this.update({ pending: new Set([...this.snapshot.pending, id]) });
    try {
      if (save) await requestEmpty('PUT', this.url, bookmark);
      else await requestEmpty('DELETE', `${this.url}/${encodeURIComponent(id)}`);
      await this.refresh();
    } catch (error) {
      mfToast.error(save ? 'Couldn’t bookmark this turn' : 'Couldn’t remove the bookmark', {
        description: errorMessage(error),
      });
    } finally {
      const pending = new Set(this.snapshot.pending);
      pending.delete(id);
      this.update({ pending });
    }
  }
}

export function useBookmarks(chatId?: string) {
  const painted = useAfterFirstPaint();
  const port = useKnownDaemonPort();
  const url =
    painted && chatId && port != null
      ? `${apiBase(port)}/api/chats/${encodeURIComponent(chatId)}/bookmarks`
      : undefined;
  const subscribe = useCallback(
    (listener: () => void) => {
      if (!url || !chatId) return () => {};
      return (entries.get(url) ?? new BookmarkSession(url, chatId)).subscribe(listener);
    },
    [url, chatId],
  );
  const get = () => (url ? entries.get(url)?.snapshot : undefined) ?? empty;
  const snapshot = useSyncExternalStore(subscribe, get);
  return {
    ...snapshot,
    read: get,
    change: (bookmark: TurnBookmark, save: boolean) => url && entries.get(url)?.change(bookmark, save),
  };
}
