/** When a session's working tree may have changed, for every surface that reads one. */
import { useEffect } from 'react';
import type { DaemonEvent } from '@qlan-ro/mainframe-types';
import { daemonWs } from '@/lib/daemon/ws-client';

const readers = new Set<() => void>();

/** For a change this window made itself, such as a commit: the daemon sends no event for it. */
export function announceTreeChange(): void {
  readers.forEach((read) => read());
}

/** The chat that edited a file, or finished a turn: a command in it may have edited or committed. */
function chatAtWork(event: DaemonEvent): string | undefined {
  if (event.type === 'context.updated') return event.chatId;
  return event.type === 'chat.updated' && event.reason ? event.chat.id : undefined;
}

interface TreeSignalsOptions {
  active: boolean;
  /** Absent for a session with no chat yet, which listens to every chat. */
  chatId: string | undefined;
  refetch: () => void;
}

/** Work done while nobody can see the window waits until somebody can. */
export function useTreeSignals({ active, chatId, refetch }: TreeSignalsOptions): void {
  useEffect(() => {
    if (!active) return;
    let missed = false;
    const off = daemonWs.onEvent((event) => {
      const worked = chatAtWork(event);
      if (!worked || (chatId && worked !== chatId)) return;
      if (document.hidden) missed = true;
      else refetch();
    });
    const onVisible = () => {
      if (document.hidden || !missed) return;
      missed = false;
      refetch();
    };
    readers.add(refetch);
    window.addEventListener('focus', refetch);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      off();
      readers.delete(refetch);
      window.removeEventListener('focus', refetch);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [active, chatId, refetch]);
}
