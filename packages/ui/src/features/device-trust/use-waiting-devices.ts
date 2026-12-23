import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Peer } from '@qlan-ro/mainframe-client-core/api/cloud-relay';
import { createRelayDevice, type UnverifiedPeer } from '@qlan-ro/mainframe-client-core/api/cloud-relay-device';
import { apiBase, request } from '@/lib/api/http';

const POLL_MS = 10000;

/** Readers' devices the active worker doesn't trust yet, and the way to trust one. */
export interface DeviceTrust {
  waiting: readonly UnverifiedPeer[];
  trust: (peer: Peer) => Promise<void>;
}

/** One entry per device that asked to read, in this project or in one of its shared sessions. */
function readers(found: readonly UnverifiedPeer[], projectId: string, sourceId?: string) {
  const asked = found.filter((peer) => peer.role === 'viewer' && peer.projectId === projectId);
  const here = sourceId === undefined ? asked : asked.filter((peer) => peer.sourceId === sourceId);
  return [...new Map(here.map((peer) => [peer.publicKey, peer])).values()];
}

/** Asks the worker that runs the shared sessions, because each worker keeps its own trusted devices. */
export function useWaitingDevices(port: number | null, projectId?: string, sourceId?: string): DeviceTrust {
  const [waiting, setWaiting] = useState<readonly UnverifiedPeer[]>([]);
  const idle = port === null || projectId === undefined;
  const worker = useMemo(
    () =>
      idle
        ? null
        : createRelayDevice((path, body) =>
            request(body === undefined ? 'GET' : 'POST', `${apiBase(port)}/api/relay/${path}`, body),
          ),
    [idle, port],
  );
  const refresh = useCallback(async () => {
    const found = await worker?.unverified().catch(() => null);
    if (found) setWaiting(found);
  }, [worker]);
  useEffect(() => {
    if (!worker) return;
    void refresh();
    const timer = setInterval(() => !document.hidden && void refresh(), POLL_MS);
    return () => clearInterval(timer);
  }, [worker, refresh]);
  const trust = useCallback(
    async (peer: Peer) => {
      await worker?.trust(peer);
      await refresh();
    },
    [worker, refresh],
  );
  return useMemo(
    () => ({ waiting: projectId === undefined ? [] : readers(waiting, projectId, sourceId), trust }),
    [waiting, projectId, sourceId, trust],
  );
}
