import { useEffect, useState, useSyncExternalStore } from 'react';
import { peekRemoteDaemons, useRemoteDaemons } from '@/features/daemon/use-daemon-registry';
import { subscribeWorkerBindings } from '@/features/sessions/run-on/worker-bindings';
import { isWorkspace } from '@/lib/daemon/workspace';
import { boundProject } from './choose-project';
import { usePlacement, type Origin, type RemoteBot } from './placement-store';
import { workerApi } from './worker-client';

const NONE: RemoteBot[] = [];
/** Last list read on each worker for a project there. In memory only. */
const lastRead = new Map<string, RemoteBot[]>();
const readKey = (workerId: string, projectId: string) => JSON.stringify([workerId, projectId]);

export async function linkedPersonalBots(origin: Origin, workerId: string): Promise<RemoteBot[]> {
  if (workerId === origin.workerId || isWorkspace(origin.workerId) || isWorkspace(workerId)) return NONE;
  const projectId = boundProject(workerId, origin);
  if (!projectId) return NONE;
  const api = await workerApi(workerId);
  const { bots } = await api.directory(projectId);
  if (boundProject(workerId, origin) !== projectId) return NONE;
  const found = bots
    .filter((b) => b.personal && !b.coordinator && !b.shared)
    .map((b) => ({ workerId, projectId, botId: b.id, name: b.name, personal: true }));
  lastRead.set(readKey(workerId, projectId), found);
  return found;
}

/** The personal bots `origin` can ask on its linked workers, or undefined until each of them answered once. */
export function knownPersonalBots(origin: Origin): RemoteBot[] | undefined {
  const lists = peekRemoteDaemons().flatMap(({ id }) => {
    const projectId = id === origin.workerId ? undefined : boundProject(id, origin);
    return projectId ? [lastRead.get(readKey(id, projectId))] : [];
  });
  return lists.every((list) => list !== undefined) ? lists.flat() : undefined;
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
