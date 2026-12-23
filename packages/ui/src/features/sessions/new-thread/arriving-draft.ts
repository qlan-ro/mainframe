/** A new session asked for in a project that only another worker has: it opens once that worker's lists are in. */
import { useEffect, useEffectEvent } from 'react';
import { create } from 'zustand';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useOwnListReady } from '../runtime/use-worker-index';
import { useStartProjectSession } from './use-start-new-session';

interface Arrival {
  workerId: string;
  projectId: string;
  isCurrent: () => boolean;
}

const useArrival = create<{ arrival: Arrival | null }>(() => ({ arrival: null }));

export const startOnArrival = (arrival: Arrival) => useArrival.setState({ arrival });
export function isDraftArriving(): boolean {
  const { arrival } = useArrival.getState();
  return arrival?.workerId === getActiveDaemon().id && arrival.isCurrent();
}

export function useArrivingDraft(): void {
  const ready = useOwnListReady();
  const arrival = useArrival((s) => s.arrival);
  const start = useEffectEvent(useStartProjectSession());
  useEffect(() => {
    if (!ready || arrival?.workerId !== getActiveDaemon().id) return;
    useArrival.setState({ arrival: null });
    if (arrival.isCurrent()) start(arrival.projectId);
  }, [ready, arrival]);
}
