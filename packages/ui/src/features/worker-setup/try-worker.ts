import { useEffect, useEffectEvent } from 'react';
import { create } from 'zustand';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { boundProject } from '../cloud/workspace';
import { useActiveDaemon } from '../daemon/active-daemon-context';
import type { DaemonSwitch } from '../daemon/switch-options';
import { daemonTarget } from '../daemon/use-daemon-registry';
import { connectWorkspace, isWorkspace } from '../project-workers/workspace-access';
import { enterWorkspace } from '../project-workers/workspace-project';
import { useCarriedThread } from '../sessions/new-thread/draft-carry';
import { useOpenNewThreadDraft } from '../sessions/new-thread/use-open-new-thread-draft';
import { endTrial } from './ready';
import type { WorkerSetup } from './setups';
import { ownedProject, workerRef } from './steps';

type Trial = { daemonId: string; projectId: string | null; adapterId?: string };

/** Changing worker remounts the app, so the session to open waits here for the new worker's screen. */
const useTrial = create<{ trial: Trial | null }>(() => ({ trial: null }));

async function openPersonal(setup: WorkerSetup, change: DaemonSwitch): Promise<Trial> {
  const { id } = workerRef(setup);
  if (getActiveDaemon().id !== id) {
    const target = await daemonTarget(id);
    if (!target) throw new Error('This worker is no longer paired with this Mac.');
    await change(target, { carry: 'written' });
  }
  endTrial(id);
  return { daemonId: id, projectId: null };
}

async function openProject(setup: WorkerSetup, change: DaemonSwitch): Promise<Trial> {
  const { account, project, api } = await ownedProject(setup.project!);
  const worker = await api.get(setup.cloudWorker!.id);
  const localId = boundProject(account, project) ?? undefined;
  let projectId: string | undefined;
  await connectWorkspace(worker, account, async (target) => {
    if (isWorkspace(target.id)) {
      const enter: DaemonSwitch = (t) => change(t, { carry: 'written' });
      projectId = await enterWorkspace({ account, project }, target, localId, enter);
    } else await change(target);
  });
  return { daemonId: 'workspace:' + worker.workspaceId, projectId: projectId ?? null };
}

/** Switches to the finished worker and opens a new session there. */
export async function tryWorker(setup: WorkerSetup, change: DaemonSwitch) {
  const trial = await (setup.project ? openProject(setup, change) : openPersonal(setup, change));
  useTrial.setState({ trial: { ...trial, adapterId: setup.target ? setup.providers[0] : undefined } });
}

export function useOpenTrial() {
  const { target } = useActiveDaemon();
  const open = useOpenNewThreadDraft();
  const trial = useTrial((s) => s.trial);
  const begin = useEffectEvent(({ projectId, adapterId }: Trial) => {
    useTrial.setState({ trial: null });
    // A message brought along from the other worker is already in a new session here.
    if (!useCarriedThread.getState().id) void open({ projectId, adapterId }).catch(() => undefined);
  });
  useEffect(() => {
    if (trial?.daemonId === target.id) begin(trial);
  }, [trial, target.id]);
}
