import { useEffect, useState } from 'react';
import type { AdapterInfo, Project } from '@qlan-ro/mainframe-types';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useRemoteDaemons } from '../daemon/use-daemon-registry';
import { useActiveWorkerId } from '../projects/placement/worker-client';
import { useGranted } from '../project-workers/use-workspaces';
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

/** Every worker of this person but the source. */
export function useMoveDestinations(localId: string): MoveDestination[] {
  const active = useActiveWorkerId();
  return useOwnWorkers(localId).filter((d) => d.id !== active);
}

/** `vacant` are the shared projects that have no folder on the worker, so nothing can land in them yet. */
export type DestinationOptions = { projects: Project[]; vacant: string[]; adapters: AdapterInfo[]; bound?: string };

async function readProjects(client: DestinationClient) {
  const listed = (await client.projects()).filter((p) => p.available !== false && !p.parentProjectId);
  const named = listed.filter((p) => p.kind === 'named');
  const folders = await Promise.all(named.map((p) => client.folders(p.id)));
  const vacant = named.filter((_, i) => folders[i]!.length === 0).map((p) => p.id);
  return { projects: listed.filter((p) => !vacant.includes(p.id)), vacant };
}

type Loaded = { client: DestinationClient; options?: DestinationOptions; failed?: string };

export function useDestinationOptions(client: DestinationClient | undefined, localId = '') {
  const [loaded, setLoaded] = useState<Loaded>();
  useEffect(() => {
    if (!client) return;
    let current = true;
    Promise.all([readProjects(client), client.adapters()]).then(
      ([projects, adapters]) => {
        if (!current) return;
        const key = { originWorkerId: getActiveDaemon().id, originProjectId: localId, workerId: client.id };
        const options = {
          ...projects,
          adapters: adapters.filter((a) => a.installed),
          bound: getWorkerBinding(key) ?? getBindingBack(key),
        };
        setLoaded({ client, options });
      },
      (e: unknown) => {
        if (current) setLoaded({ client, failed: e instanceof Error ? e.message : `Couldn’t read ${client.label}.` });
      },
    );
    return () => {
      current = false;
    };
  }, [client, localId]);
  return loaded && loaded.client === client ? loaded : { options: undefined, failed: undefined };
}
