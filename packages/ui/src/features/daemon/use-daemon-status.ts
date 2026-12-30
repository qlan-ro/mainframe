import { useCallback, useSyncExternalStore } from 'react';
import { useConnectionStatus } from '@/app/ConnectionStatusContext';
import { getAuthFailureSnapshot, subscribeAuthFailures } from '@/lib/daemon/auth-failure-store';
import { useActiveDaemon } from './active-daemon-context';
import type { DaemonStatus } from './daemon-status';

/** The live status of each worker. Only the active one has a socket; the others read `connected` until they refuse a token. */
export function useDaemonStatus(): (id: string) => DaemonStatus {
  const activeId = useActiveDaemon().target.id;
  const { state } = useConnectionStatus();
  const auth = useSyncExternalStore(subscribeAuthFailures, getAuthFailureSnapshot);
  return useCallback(
    (id) => {
      const active = id === activeId;
      // A dead socket outranks a stale token: re-pairing can't reach the daemon.
      if (active && state === 'disconnected') return 'unreachable';
      if (auth.failedIds.has(id)) return 'needs-repair';
      return !active || state === 'connected' ? 'connected' : 'connecting';
    },
    [activeId, state, auth],
  );
}
