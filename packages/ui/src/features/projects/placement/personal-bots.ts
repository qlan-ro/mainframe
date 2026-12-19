import { useEffect, useState, useSyncExternalStore } from 'react';
import { useRemoteDaemons } from '@/features/daemon/use-daemon-registry';
import { subscribeWorkerBindings } from '@/features/sessions/run-on/worker-bindings';
import { isWorkspace } from '@/lib/daemon/workspace';
import { boundProject } from './choose-project';
import { usePlacement, type Origin, type RemoteBot } from './placement-store';
import { workerApi } from './worker-client';

const NONE: RemoteBot[] = [];

export async function linkedPersonalBots(origin: Origin, workerId: string): Promise<RemoteBot[]> {
  if (workerId === origin.workerId || isWorkspace(origin.workerId) || isWorkspace(workerId)) return NONE;
  const projectId = boundProject(workerId, origin);
  if (!projectId) return NONE;
  const api = await workerApi(workerId);
  const { bots } = await api.directory(projectId);
  if (boundProject(workerId, origin) !== projectId) return NONE;
  return bots
    .filter((b) => b.personal && !b.coordinator && !b.shared)
    .map((b) => ({ workerId, projectId, botId: b.id, name: b.name, personal: true }));
}

export function useLinkedPersonalBots({ workerId, projectId }: Origin) {
  const remotes = useRemoteDaemons();
  const created = usePlacement((s) => s.remoteBots);
  const [results, setResults] = useState<{ key: string; bots: RemoteBot[] }>();
  const key = useSyncExternalStore(subscribeWorkerBindings, () =>
    JSON.stringify([workerId, projectId, remotes.map(({ id }) => [id, boundProject(id, { workerId, projectId })])]),
  );
  useEffect(() => {
    let live = true;
    const origin = { workerId, projectId };
    if (!remotes.some(({ id }) => boundProject(id, origin))) return;
    void Promise.all(remotes.map(({ id }) => linkedPersonalBots(origin, id).catch(() => NONE))).then((lists) => {
      if (live) setResults({ key, bots: lists.flat() });
    });
    return () => {
      live = false;
    };
  }, [key, remotes, created, workerId, projectId]);
  return results?.key === key ? results.bots : NONE;
}
