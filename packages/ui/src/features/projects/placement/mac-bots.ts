/**
 * Private specialists on This Mac that a Home on another worker can ask (J42).
 * Listed only through a Run on binding a person confirmed from that Home's
 * project to a project on This Mac; read live there, ids and names only.
 */
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { create } from 'zustand';
import { askWorkerProject, boundProject } from './choose-project';
import { LOCAL_WORKER, originKey, usePlacement, type Origin, type RemoteBot } from './placement-store';
import { workerApi } from './worker-client';

const NONE: RemoteBot[] = [];
/** Last list read per Home project, so a sleeping Mac's bots stay addressable. In memory only. */
const lastRead = new Map<string, RemoteBot[]>();
const useLinkVersion = create<{ version: number }>(() => ({ version: 0 }));

export const macProjectOf = (origin: Origin) =>
  origin.workerId === LOCAL_WORKER ? undefined : boundProject(LOCAL_WORKER, origin);

/** Asks which project on This Mac stands for `origin`; the person confirms it. */
export async function linkMacProject(origin: Origin, originName: string): Promise<string | undefined> {
  const projectId = await askWorkerProject({
    workerId: LOCAL_WORKER,
    origin,
    originName,
    missing: false,
  });
  if (projectId) useLinkVersion.setState(({ version }) => ({ version: version + 1 }));
  return projectId;
}

/** The private specialists in the linked This Mac project, read there now. */
export async function macSpecialists(origin: Origin): Promise<RemoteBot[]> {
  const projectId = macProjectOf(origin);
  if (!projectId) return NONE;
  const { bots } = await (await workerApi(LOCAL_WORKER)).directory(projectId);
  return bots
    .filter((b) => !b.coordinator && !b.shared)
    .map((b) => ({ workerId: LOCAL_WORKER, projectId, botId: b.id, name: b.name }));
}

export function useMacProject(origin: Origin) {
  return useSyncExternalStore(useLinkVersion.subscribe, () => macProjectOf(origin));
}

export function useMacSpecialists({ workerId, projectId }: Origin): RemoteBot[] {
  const linked = useMacProject({ workerId, projectId });
  const key = JSON.stringify([originKey({ workerId, projectId }), linked]);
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
  }, [workerId, projectId, linked, key]);
  if (!linked) return NONE;
  return read?.key === key ? read.bots : (lastRead.get(key) ?? NONE);
}

/** Specialists on other workers this project's Home can ask: those placed from here, then This Mac's linked ones. */
export function useRemoteBots(origin: Origin): RemoteBot[] {
  const placed = usePlacement((p) => p.remoteBots[originKey(origin)] ?? NONE);
  const onMac = useMacSpecialists(origin);
  return useMemo(
    () => [...placed, ...onMac.filter((m) => !placed.some((p) => p.workerId === m.workerId && p.botId === m.botId))],
    [placed, onMac],
  );
}
