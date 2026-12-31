/** The person's bots without a project on their other workers. Any chat can ask them; none needs a linked project. */
import { useEffect, useMemo } from 'react';
import { NO_PROJECT } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { peekRemoteDaemons, useRemoteDaemons } from '@/features/daemon/use-daemon-registry';
import { isWorkspace } from '@/lib/daemon/workspace';
import { guardedStorage } from '@/lib/guarded-storage';
import { LOCAL_WORKER, type RemoteBot } from './placement-store';
import { workerApi } from './worker-client';

/** The last list read on each worker, kept over a restart for one that is offline then. */
export const useProjectless = create<Record<string, RemoteBot[]>>()(
  persist(() => ({}), { name: 'mf-projectless-bots', storage: guardedStorage() }),
);

const NONE: RemoteBot[] = [];

const othersThan = (workerId: string, remotes: readonly { id: string }[]) =>
  [LOCAL_WORKER, ...remotes.map(({ id }) => id)].filter((id) => id !== workerId && !isWorkspace(id));

/** A worker that doesn't answer keeps its last list. */
export async function readProjectless(workerId: string): Promise<void> {
  try {
    const { bots } = await (await workerApi(workerId)).directory(NO_PROJECT);
    const found = bots
      .filter((bot) => !bot.coordinator)
      .map(({ id, name, face }) => ({ workerId, projectId: NO_PROJECT, botId: id, name, face }));
    useProjectless.setState({ [workerId]: found });
  } catch (error) {
    console.warn('[projects] could not read the bots without a project on another worker', error);
  }
}

export function knownProjectless(workerId: string): RemoteBot[] {
  const lists = useProjectless.getState();
  return othersThan(workerId, peekRemoteDaemons()).flatMap((id) => lists[id] ?? NONE);
}

export function useProjectlessElsewhere(workerId: string): RemoteBot[] {
  const others = othersThan(workerId, useRemoteDaemons());
  const key = JSON.stringify(others);
  const lists = useProjectless();
  useEffect(() => {
    for (const id of JSON.parse(key) as string[]) void readProjectless(id);
  }, [key]);
  return useMemo(() => (JSON.parse(key) as string[]).flatMap((id) => lists[id] ?? NONE), [key, lists]);
}
