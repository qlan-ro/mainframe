/** When a session's working tree may have changed, for every surface that reads one. */
import { useEffect, useState } from 'react';
import type { DaemonEvent } from '@qlan-ro/mainframe-types';
import { daemonWs } from '@/lib/daemon/ws-client';

/** How long chat work waits, so that what follows it shares its read. */
const WORK_GAP_MS = 1000;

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
  /** A read is under way. */
  reading: boolean;
  /** Absent for a session with no chat yet, which listens to every chat. */
  chatId: string | undefined;
  refetch: () => void;
}

/**
 * Each read scans the whole repository, so chat work never starts one while
 * another runs. Work done while nobody can see the window waits until somebody can.
 */
export function useTreeSignals({ active, reading, chatId, refetch }: TreeSignalsOptions): void {
  const [worked, setWorked] = useState(false);

  useEffect(() => {
    if (!worked || reading) return;
    const timer = setTimeout(() => {
      setWorked(false);
      refetch();
    }, WORK_GAP_MS);
    return () => clearTimeout(timer);
  }, [worked, reading, refetch]);

  useEffect(() => {
    if (!active) return;
    let missed = false;
    const off = daemonWs.onEvent((event) => {
      const chat = chatAtWork(event);
      if (!chat || (chatId && chat !== chatId)) return;
      if (document.hidden) missed = true;
      else setWorked(true);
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
      setWorked(false);
      off();
      readers.delete(refetch);
      window.removeEventListener('focus', refetch);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [active, chatId, refetch]);
}
