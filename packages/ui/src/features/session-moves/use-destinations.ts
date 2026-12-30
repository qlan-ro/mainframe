import { useEffect, useState } from 'react';
import type { AdapterInfo, Project } from '@qlan-ro/mainframe-types';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useSharedWork } from '../cloud/workspace';
import { remoteDaemonsLoaded, useRemoteDaemons } from '../daemon/use-daemon-registry';
import { useActiveWorkerId } from '../projects/placement/worker-client';
import { useGranted } from '../project-workers/use-workspaces';
import { linkedCopy } from '../cloud/linked-copy';
import { getBindingBack, getWorkerBinding } from '../sessions/run-on/worker-bindings';
import type { DestinationClient, MoveDestination } from './destinations';

/** This Mac, paired personal workers and granted project workspaces, the one in use among them. */
export function useOwnWorkers(localId?: string): MoveDestination[] {
  const remotes = useRemoteDaemons();
  const granted = useGranted(localId);
  const personal = [{ id: 'local', label: 'This Mac' }, ...remotes.map((m) => ({ id: m.id, label: m.label }))];
  const spaces = (granted?.workers ?? []).map((worker) => ({
    id: 'workspace:' + worker.workspaceId,
    label: worker.name,
    grant: { worker, account: granted!.account },
  }));
  return [...personal, ...spaces];
}

/** The one worker there is to choose. Nothing while more may still be found. */
export function useOnlyWorker(localId?: string): MoveDestination | undefined {
  const workers = useOwnWorkers(localId);
  const shared = useSharedWork(localId)?.project;
  const granted = useGranted(localId);
  const known = remoteDaemonsLoaded() && (!shared || !!granted);
  return known && workers.length === 1 ? workers[0] : undefined;
}

/** Every worker of this person but the source. */
export function useMoveDestinations(localId: string): MoveDestination[] {
  const active = useActiveWorkerId();
  return useOwnWorkers(localId).filter((d) => d.id !== active);
}

export type DestinationOptions = { projects: Project[]; adapters: AdapterInfo[]; bound?: string };

type Loaded = { client: DestinationClient; options?: DestinationOptions; failed?: string };

async function readOptions(client: DestinationClient, localId: string): Promise<DestinationOptions> {
  const [projects, adapters] = await Promise.all([client.projects(), client.adapters()]);
  const here = getActiveDaemon().id;
  const key = { originWorkerId: here, originProjectId: localId, workerId: client.id };
  return {
    projects: projects.filter((p) => p.available !== false && !p.parentProjectId),
    adapters: adapters.filter((a) => a.installed),
    bound:
      getWorkerBinding(key) ?? getBindingBack(key) ?? linkedCopy(client.id, { workerId: here, projectId: localId }),
  };
}

export function useDestinationOptions(client: DestinationClient | undefined, localId = '') {
  const [loaded, setLoaded] = useState<Loaded>();
  useEffect(() => {
    if (!client) return;
    let current = true;
    readOptions(client, localId).then(
      (options) => current && setLoaded({ client, options }),
      (e: unknown) => {
        if (current) setLoaded({ client, failed: e instanceof Error ? e.message : `Couldn’t read ${client.label}.` });
      },
    );
    return () => {
      current = false;
    };
  }, [client, localId]);
  const reload = async () => {
    if (client) setLoaded({ client, options: await readOptions(client, localId) });
  };
  const { options, failed } = loaded?.client === client && loaded ? loaded : {};
  return { options, failed, reload };
}
