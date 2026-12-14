import { useCallback, useEffect, useRef, useState } from 'react';
import type { useBridgeRequests } from './bridge-requests';

type Request = ReturnType<typeof useBridgeRequests>['request'];
type Applied = { generation: string; showRunningSteps: boolean };
type Page = { ready: boolean; generation: string; changed: unknown };

export function usePreferenceDelivery(wanted: boolean, { ready, generation, changed }: Page, request: Request) {
  const [applied, setApplied] = useState<Applied | null>(null);
  const [retry, setRetry] = useState(0);
  const latest = useRef(wanted);
  const sending = useRef('');
  const uncertain = useRef(false);
  useEffect(() => {
    sending.current = '';
    uncertain.current = false;
    setApplied(null);
  }, [generation]);
  useEffect(() => {
    latest.current = wanted;
  }, [wanted]);

  useEffect(() => {
    if (!ready || applied?.generation !== generation || sending.current === generation) return;
    if (applied.showRunningSteps === wanted && !uncertain.current) return;
    sending.current = generation;
    void request({ type: 'preferences', showRunningSteps: wanted })
      .catch(() => 'unavailable' as const)
      .then((outcome) => {
        if (sending.current !== generation) return;
        sending.current = '';
        // The page may have applied the choice even if its reply never arrived.
        uncertain.current = outcome !== 'accepted';
        if (outcome === 'accepted') {
          setApplied((prior) => (prior?.generation === generation ? { generation, showRunningSteps: wanted } : prior));
        } else if (latest.current !== wanted) {
          setRetry((count) => count + 1);
        }
      });
  }, [ready, applied, wanted, generation, request, changed, retry]);

  return useCallback(
    (generation: string, showRunningSteps: boolean) => setApplied({ generation, showRunningSteps }),
    [],
  );
}
