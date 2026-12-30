import { useEffect, useEffectEvent } from 'react';
import type { Arrivals } from '@qlan-ro/mainframe-types';
import { useHost } from './index';

/** Hands over what the shell keeps for this window, also what came before it was up. The shell keeps it until `ready`. */
export function useArrival<K extends keyof Arrivals>(
  kind: K,
  handle: (value: Arrivals[K]) => void,
  ready = true,
): void {
  const { arrivals } = useHost();
  const take = useEffectEvent(() => {
    arrivals.take(kind).then(
      (value) => value && handle(value),
      (error: unknown) => console.warn('[host] could not take an arrival', { kind, error }),
    );
  });
  useEffect(() => {
    if (!ready) return;
    const listening = arrivals.onArrived((arrived) => arrived === kind && take());
    take();
    return () => void listening.then((stop) => stop()).catch(() => undefined);
  }, [arrivals, kind, ready]);
}
