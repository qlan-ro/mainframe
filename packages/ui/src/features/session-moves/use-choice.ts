/** Who gets the chat and where it lands there, with what is known already filled in. */
import { useEffect, useState } from 'react';
import { useProjectsStore } from '@/store/projects';
import { repositoryFolder } from './clone-project';
import type { DestinationClient, MoveDestination } from './destinations';
import type { HandOffRequest } from './hand-off-request';
import { lastHandOffWorker } from './last-worker';
import { useDestinationOptions } from './use-destinations';
import { allTargets, suggestedTarget, targetId, useHandOffTargets, type Targets } from './use-hand-off-targets';
import { workerChoice, type Picked } from './WorkerFields';

export interface Connection {
  client?: DestinationClient;
  /** Why the chosen worker can't be used. */
  failed?: string;
  connect: (dest: MoveDestination | undefined) => Promise<unknown>;
}

/** The agent's suggestion, else the worker used last, else the only one there is. */
function firstTarget({ suggestion }: HandOffRequest, targets: Targets) {
  if (suggestion?.target) return suggestedTarget(targets, suggestion.target);
  const { workers } = targets;
  const worker = lastHandOffWorker(workers) ?? (workers.length === 1 ? workers[0] : undefined);
  return worker && ({ kind: 'worker', worker } as const);
}

/** The owner's own choice stands from the moment they make it. */
function useTarget(request: HandOffRequest, targets: Targets, connect: Connection['connect']) {
  const earlier = request.again?.workerId;
  const [chosen, setChosen] = useState<string | undefined>(earlier && `worker:${earlier}`);
  const target = chosen ? allTargets(targets).find((t) => targetId(t) === chosen) : firstTarget(request, targets);
  const worker = target?.kind === 'worker' ? target.worker : undefined;
  const workerId = worker?.id;
  useEffect(() => {
    void connect(worker);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only another worker reconnects
  }, [workerId]);
  return { target, choose: setChosen };
}

export function useChoice(request: HandOffRequest, { client, failed: lost, connect }: Connection) {
  const { localId, again } = request;
  const targets = useHandOffTargets(localId);
  const { target, choose } = useTarget(request, targets, connect);
  const { options, failed, reload } = useDestinationOptions(client, localId);
  const local = useProjectsStore((s) => s.projects.find((p) => p.id === localId));
  const [picked, setPicked] = useState<Picked>({ project: again?.projectId, adapter: again?.adapterId });
  const [changing, setChanging] = useState(false);
  const name = local?.name ?? 'the project';
  const defaults = { name, folder: repositoryFolder(name, local?.path), adapter: request.adapterId };
  const { choice, missing, ...shown } = workerChoice(options, picked, defaults);
  const connected = target?.kind === 'worker' && client?.id === target.worker.id;
  return {
    targets,
    target,
    options,
    failed: lost ?? failed,
    choice: connected ? choice : undefined,
    /** What the person still has to choose. */
    missing: target ? (connected ? missing : undefined) : 'Choose a worker or a person first',
    /** One sentence says it all, unless something is missing or the person wants to see the boxes. */
    settled: !changing && !!choice && !('clone' in choice),
    change: () => setChanging(true),
    fields: {
      name,
      options,
      ...shown,
      onPick: (next: Picked) => {
        setChanging(true);
        setPicked({ ...picked, ...next });
      },
    },
    retarget: (id: string) => {
      setPicked({});
      setChanging(false);
      choose(id);
    },
    /** The clone is there now, so the chat can land in it. */
    landed: async (projectId: string) => {
      await reload();
      setPicked({ ...picked, project: projectId });
    },
  };
}
