import { useEffect } from 'react';
import { create } from 'zustand';
import { useChatExtrasSelector } from '@/features/chat/runtime/chat-extras';
import { readDiskSpace } from '@/lib/api/disk';
import { useFreeUpSpace } from './free-up-space';

const LOW = 10_000_000_000;
const LOOK_EVERY_MS = 60_000;

export interface LowDisk {
  port: number;
  freeBytes: number;
}

/** By worker port. Every message box on screen shares one reading. */
const useDisks = create<{ free: Record<number, number>; readAt: Record<number, number> }>(() => ({
  free: {},
  readAt: {},
}));

function look(port: number) {
  if (document.hidden) return;
  // Two message boxes share a reading.
  if (Date.now() - (useDisks.getState().readAt[port] ?? 0) < LOOK_EVERY_MS / 2) return;
  useDisks.setState(({ readAt }) => ({ readAt: { ...readAt, [port]: Date.now() } }));
  void readDiskSpace(port).then(
    ({ freeBytes }) => useDisks.setState(({ free }) => ({ free: { ...free, [port]: freeBytes } })),
    (error: unknown) => console.warn('[disk]', error),
  );
}

useFreeUpSpace.subscribe(({ freed }, before) => {
  if (freed !== before.freed) useDisks.setState({ readAt: {} });
});

/** What is left on this chat's worker, once that is less than 10 GB. */
export function useLowDisk(): LowDisk | null {
  const port = useChatExtrasSelector((extras) => extras?.port);
  const freed = useFreeUpSpace((s) => s.freed);
  const freeBytes = useDisks((s) => (port == null ? undefined : s.free[port]));
  useEffect(() => {
    if (port == null) return;
    look(port);
    const timer = setInterval(() => look(port), LOOK_EVERY_MS);
    const seen = () => look(port);
    document.addEventListener('visibilitychange', seen);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', seen);
    };
  }, [port, freed]);
  return port != null && freeBytes !== undefined && freeBytes < LOW ? { port, freeBytes } : null;
}
