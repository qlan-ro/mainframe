import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { isDisconnected, useServersStore } from '../store/servers';

/** A new connection after the phone slept takes less, and says nothing. */
const QUIET_MS = 1_000;
const GIVE_UP_MS = 10_000;

/** The page about a worker that doesn't answer, opened from the line that says so. */
export const useWorkerPage = create<{ open: boolean }>(() => ({ open: false }));
export const openWorkerPage = () => useWorkerPage.setState({ open: true });
export const closeWorkerPage = () => useWorkerPage.setState({ open: false });

export type Loss = 'short' | 'reconnecting' | 'unreachable';

function lossAt(since: number, now: number): Loss {
  if (now - since >= GIVE_UP_MS) return 'unreachable';
  return now - since >= QUIET_MS ? 'reconnecting' : 'short';
}

/** Undefined while the worker in use answers, or when it is off for another reason than the connection. */
export function useLostWorker(): { label: string; loss: Loss } | undefined {
  const server = useServersStore((s) => s.servers.find(({ id }) => id === s.activeId));
  const since = useServersStore((s) => (s.activeId ? s.lostAt[s.activeId] : undefined));
  const dropped = useServersStore((s) => {
    const status = s.activeId ? s.status[s.activeId] : undefined;
    return (status === 'unreachable' || status === 'connecting') && !isDisconnected(s.activeId);
  });
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (since === undefined || !dropped) return;
    const tick = () => setNow(Date.now());
    tick();
    const timers = [QUIET_MS, GIVE_UP_MS].map((ms) => setTimeout(tick, Math.max(0, since + ms - Date.now())));
    return () => timers.forEach(clearTimeout);
  }, [since, dropped]);
  if (!server || since === undefined || !dropped) return undefined;
  return { label: server.label, loss: lossAt(since, Math.max(now, since)) };
}
