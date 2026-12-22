import { useCallback, useEffect, useRef, useState } from 'react';
import type { useBridgeRequests } from './bridge-requests';

type Request = ReturnType<typeof useBridgeRequests>['request'];
export type Preferences = { showRunningSteps: boolean; showMentionedFiles: boolean };
type Applied = { generation: string; preferences: Preferences };
type Page = { ready: boolean; generation: string; changed: unknown };

const same = (a: Preferences, b: Preferences) =>
  a.showRunningSteps === b.showRunningSteps && a.showMentionedFiles === b.showMentionedFiles;

export function usePreferenceDelivery(wanted: Preferences, { ready, generation, changed }: Page, request: Request) {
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
    if (same(applied.preferences, wanted) && !uncertain.current) return;
    sending.current = generation;
    void request({ type: 'preferences', ...wanted })
      .catch(() => 'unavailable' as const)
      .then((outcome) => {
        if (sending.current !== generation) return;
        sending.current = '';
        // The page may have applied the choice even if its reply never arrived.
        uncertain.current = outcome !== 'accepted';
        if (outcome === 'accepted') {
          setApplied((prior) => (prior?.generation === generation ? { generation, preferences: wanted } : prior));
        } else if (!same(latest.current, wanted)) {
          setRetry((count) => count + 1);
        }
      });
  }, [ready, applied, wanted, generation, request, changed, retry]);

  return useCallback((generation: string, preferences: Preferences) => setApplied({ generation, preferences }), []);
}
