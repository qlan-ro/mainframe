/**
 * Private specialists on This Mac that a Home on another worker can ask (J42).
 * Listed only through a Run on binding a person confirmed from that Home's
 * project to a project on This Mac; read live there, ids, names and faces only.
 */
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { NO_PROJECT } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { peekRemoteDaemons, useRemoteDaemons } from '@/features/daemon/use-daemon-registry';
import { useWorkerSessions, type WorkerBots } from '@/features/sessions/runtime/worker-sessions';
import { isWorkspace } from '@/lib/daemon/workspace';
import { subscribeWorkerBindings } from '@/features/sessions/run-on/worker-bindings';
import { askWorkerProject, boundProject } from './choose-project';
import { LOCAL_WORKER, originKey, usePlacement, type Origin, type RemoteBot } from './placement-store';
import { workerApi } from './worker-client';

const NONE: RemoteBot[] = [];
/** Last list read per Home project, so a sleeping Mac's bots stay addressable. In memory only. */
const lastRead = new Map<string, RemoteBot[]>();
const readKey = (origin: Origin, linked?: string) => JSON.stringify([originKey(origin), linked]);

export const macProjectOf = (origin: Origin) =>
  origin.workerId === LOCAL_WORKER ? undefined : boundProject(LOCAL_WORKER, origin);

/** Asks which project on This Mac stands for `origin`; the person confirms it. */
export async function linkMacProject(origin: Origin, originName: string): Promise<string | undefined> {
  return askWorkerProject({
    workerId: LOCAL_WORKER,
    origin,
    originName,
    missing: false,
  });
}

/** The private specialists in the linked This Mac project, read there now. */
export async function macSpecialists(origin: Origin): Promise<RemoteBot[]> {
  const projectId = macProjectOf(origin);
  if (!projectId) return NONE;
  const { bots } = await (await workerApi(LOCAL_WORKER)).directory(projectId);
  return bots
    .filter((b) => !b.coordinator && !b.shared)
    .map((b) => ({
      workerId: LOCAL_WORKER,
      projectId,
      botId: b.id,
      name: b.name,
      face: b.face,
    }));
}

export function useMacProject(origin: Origin) {
  return useSyncExternalStore(subscribeWorkerBindings, () => macProjectOf(origin));
}

export function useMacSpecialists({ workerId, projectId }: Origin): RemoteBot[] {
  const linked = useMacProject({ workerId, projectId });
  const key = readKey({ workerId, projectId }, linked);
  const placed = usePlacement((p) => p.remoteBots);
  const [read, setRead] = useState<{ key: string; bots: RemoteBot[] }>();
  useEffect(() => {
    if (!linked) return;
    let live = true;
    macSpecialists({ workerId, projectId }).then(
      (bots) => {
        lastRead.set(key, bots);
        if (live) setRead({ key, bots });
      },
      () => {
        /* This Mac is unreachable: keep the last list; a send rechecks there */
      },
    );
    return () => {
      live = false;
    };
  }, [workerId, projectId, linked, key, placed]);
  if (!linked) return NONE;
  return read?.key === key ? read.bots : (lastRead.get(key) ?? NONE);
}

const othersThan = (workerId: string, remotes: readonly { id: string }[]) =>
  [LOCAL_WORKER, ...remotes.map(({ id }) => id)].filter((id) => id !== workerId && !isWorkspace(id));

const projectlessOn = (workerId: string, bots: WorkerBots = {}): RemoteBot[] =>
  Object.values(bots).flatMap(({ id, name, face, coordinator, projectId }) =>
    projectId === NO_PROJECT && !coordinator ? [{ workerId, projectId, botId: id, name, face }] : [],
  );

/** The person's bots without a project on their other workers, as last seen there. Any chat can ask them. */
function useProjectlessElsewhere(workerId: string): RemoteBot[] {
  const remotes = useRemoteDaemons();
  const others = useMemo(() => othersThan(workerId, remotes), [workerId, remotes]);
  const lists = useWorkerSessions(useShallow((s) => others.map((id) => s.workers[id]?.bots)));
  return useMemo(() => others.flatMap((id, i) => projectlessOn(id, lists[i])), [others, lists]);
}

function knownProjectless(workerId: string): RemoteBot[] {
  const { workers } = useWorkerSessions.getState();
  return othersThan(workerId, peekRemoteDaemons()).flatMap((id) => projectlessOn(id, workers[id]?.bots));
}

const combine = (bots: RemoteBot[]): RemoteBot[] => [
  ...new Map(bots.map((bot) => [JSON.stringify([bot.workerId, bot.botId]), bot])).values(),
];

/** Specialists on other workers this project's Home can ask: those placed from here, This Mac's linked ones, then those
 *  without a project. */
export function useRemoteBots(origin: Origin): RemoteBot[] {
  const placed = usePlacement((p) => p.remoteBots[originKey(origin)] ?? NONE);
  const onMac = useMacSpecialists(origin);
  const projectless = useProjectlessElsewhere(origin.workerId);
  return useMemo(() => combine([...placed, ...onMac, ...projectless]), [placed, onMac, projectless]);
}

/** Those of them that belong to the project. */
export function useProjectBotsElsewhere(origin: Origin): RemoteBot[] {
  const bots = useRemoteBots(origin);
  return useMemo(() => bots.filter((bot) => bot.projectId !== NO_PROJECT), [bots]);
}

/** The same bots as last read. Undefined while a linked This Mac hasn't answered since the app started. */
export function knownRemoteBots(origin: Origin): RemoteBot[] | undefined {
  const linked = macProjectOf(origin);
  const onMac = linked ? lastRead.get(readKey(origin, linked)) : NONE;
  if (!onMac) return;
  const placed = usePlacement.getState().remoteBots[originKey(origin)] ?? NONE;
  return combine([...placed, ...onMac, ...knownProjectless(origin.workerId)]);
}
