/** The person's bots without a project on their other workers. Any chat can ask them; none needs a linked project. */
import { useEffect, useMemo } from 'react';
import { MY_WORK } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { create } from 'zustand';
import { peekRemoteDaemons, useRemoteDaemons } from '@/features/daemon/use-daemon-registry';
import { isWorkspace } from '@/lib/daemon/workspace';
import { LOCAL_WORKER, type RemoteBot } from './placement-store';
import { workerApi } from './worker-client';

/** The last list read on each worker. In memory only. */
export const useProjectless = create<Record<string, RemoteBot[]>>(() => ({}));

const NONE: RemoteBot[] = [];

const othersThan = (workerId: string, remotes: readonly { id: string }[]) =>
  [LOCAL_WORKER, ...remotes.map(({ id }) => id)].filter((id) => id !== workerId && !isWorkspace(id));

/** A worker that doesn't answer keeps its last list. */
export async function readProjectless(workerId: string): Promise<void> {
  let found = useProjectless.getState()[workerId] ?? NONE;
  try {
    const { bots } = await (await workerApi(workerId)).directory(MY_WORK);
    found = bots
      .filter((bot) => !bot.coordinator)
      .map(({ id, name }) => ({ workerId, projectId: MY_WORK, botId: id, name }));
  } catch (error) {
    console.warn('[projects] could not read the bots without a project on another worker', error);
  }
  useProjectless.setState({ [workerId]: found });
}

/** Undefined until every other worker was asked once. */
export function knownProjectless(workerId: string): RemoteBot[] | undefined {
  const lists = useProjectless.getState();
  const others = othersThan(workerId, peekRemoteDaemons()).map((id) => lists[id]);
  return others.every((list) => list !== undefined) ? others.flat() : undefined;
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
