import { useCallback, useEffect, useRef, useState } from 'react';
import type { useBridgeRequests } from './bridge-requests';

type Request = ReturnType<typeof useBridgeRequests>['request'];
type Applied = { generation: string; showRunningSteps: boolean };
type Page = { ready: boolean; generation: string; changed: unknown };

/**
 * Keeps the open page on the viewer's running-steps choice. A page holds a value only once it answered ok,
 * to the init that carried it or to `preferences`. A choice the page did not take goes again on its next
 * state or the next change. Returns the callback that records what an accepted init carried.
 */
export function usePreferenceDelivery(wanted: boolean, { ready, generation, changed }: Page, request: Request) {
  const [applied, setApplied] = useState<Applied | null>(null);
  const [retry, setRetry] = useState(0);
  const latest = useRef(wanted);
  const sending = useRef('');
  useEffect(() => {
    latest.current = wanted;
  }, [wanted]);
  const shown = applied?.generation === generation ? applied.showRunningSteps : undefined;

  useEffect(() => {
    if (!ready || shown === undefined || shown === wanted || sending.current === generation) return;
    sending.current = generation;
    void request({ type: 'preferences', showRunningSteps: wanted })
      .catch(() => 'unavailable' as const)
      .then((outcome) => {
        if (sending.current === generation) sending.current = '';
        if (outcome === 'accepted') {
          setApplied((prior) => (prior?.generation === generation ? { generation, showRunningSteps: wanted } : prior));
        } else if (latest.current !== wanted) {
          setRetry((count) => count + 1);
        }
      });
  }, [ready, shown, wanted, generation, request, changed, retry]);

  return useCallback(
    (generation: string, showRunningSteps: boolean) => setApplied({ generation, showRunningSteps }),
    [],
  );
}
