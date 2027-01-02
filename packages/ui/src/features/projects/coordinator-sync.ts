/**
 * Follows an owner's coordinator change on each of this person's workers. Cloud
 * holds the name and a revision; every worker applies a revision once.
 */
import { useEffect } from 'react';
import { ApiRequestError } from '@qlan-ro/mainframe-client-core/api/http';
import { coordinatorRole } from '@qlan-ro/mainframe-client-core/sessions/view-model/placed-name';
import type { CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { ProjectBot } from '@qlan-ro/mainframe-types';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { mfToast } from '@/lib/toast';
import type { Account } from '../cloud/account';
import { boundProject, useSharedWork } from '../cloud/workspace';
import { useDaemonPort } from '../sessions/runtime/daemon-port-context';
import { useSessionWorkerIds } from '../sessions/runtime/use-worker-index';
import { useWorkerSessions } from '../sessions/runtime/worker-sessions';
import { refreshBots } from './bot-directory';
import { isPaired } from './placement/open-placed';
import { coordinatorSlot, unpinConversation, usePlacement, type Origin } from './placement/placement-store';
import { workerApi } from './placement/worker-client';

const held = new Set<string>();
/** By sign-in, the copies that are being brought up to date and the ones that are. */
const progress = new WeakMap<Account, { running: Set<string>; followed: Set<string> }>();

function progressOf(account: Account) {
  const known = progress.get(account) ?? { running: new Set<string>(), followed: new Set<string>() };
  progress.set(account, known);
  return known;
}

/** Leaves the project's coordinator to the dialog that is replacing it. */
export function useHoldCoordinator(cloudProjectId?: string): void {
  useEffect(() => {
    if (!cloudProjectId) return;
    held.add(cloudProjectId);
    return () => void held.delete(cloudProjectId);
  }, [cloudProjectId]);
}

const isOnline = (workerId: string) =>
  workerId === getActiveDaemon().id || !!useWorkerSessions.getState().workers[workerId]?.online;

/** Where the coordinator is: this copy of the project, and the worker its conversation went to. The latter goes first. */
function placesOf(origin: Origin): Origin[] {
  const { pins, opened } = usePlacement.getState();
  const slot = coordinatorSlot(origin);
  const away = pins[slot] ?? opened[slot];
  return away && away.workerId !== origin.workerId && isPaired(away.workerId) ? [away, origin] : [origin];
}

type Outcome = { replaced?: ProjectBot; name?: string; busy?: boolean };

async function applyOn({ workerId, projectId }: Origin, account: Account, project: CloudProject): Promise<Outcome> {
  const api = await workerApi(workerId);
  const { bots, coordinatorRevision } = await api.directory(projectId);
  const current = bots.find((bot) => bot.coordinator && !bot.removedAt);
  if (!current || coordinatorRevision === project.coordinatorRevision) return {};
  // Read after the worker's: an older answer from Cloud would undo a newer replacement.
  const { name, revision: cloudRevision } = await account.api.coordinator(project.id);
  if (!name || cloudRevision === coordinatorRevision) return {};
  if (current.chatId) {
    const chat = await api.chat(current.chatId);
    if (chat.isRunning || chat.displayStatus === 'waiting') return { busy: true };
  }
  account.signal.throwIfAborted();
  await api.changes.replaceCoordinator(projectId, {
    previousId: current.id,
    name,
    adapterId: current.adapterId ?? undefined,
    model: current.model ?? undefined,
    cloudRevision,
  });
  return { replaced: current, name };
}

function announce(project: CloudProject, { replaced, name }: Outcome) {
  if (!replaced?.chatId) return;
  const called = name && coordinatorRole(name) ? `, ${name}` : '';
  const old = coordinatorRole(replaced.name) ? replaced.name : 'the old one';
  mfToast.info(`${project.name} has a new coordinator${called}`, {
    description: `The project owner replaced ${old}. Your chats with it are in the archive.`,
  });
}

async function follow(origin: Origin, account: Account, project: CloudProject, port: number): Promise<void> {
  const { running, followed } = progressOf(account);
  const key = JSON.stringify([origin.workerId, origin.projectId, project.id, project.coordinatorRevision]);
  const places = placesOf(origin);
  if (followed.has(key) || running.has(key) || held.has(project.id) || !places.every((p) => isOnline(p.workerId)))
    return;
  running.add(key);
  try {
    let last: Outcome = {};
    for (const place of places) {
      const outcome = await applyOn(place, account, project);
      if (outcome.busy) return;
      if (outcome.replaced && !last.replaced?.chatId) last = outcome;
    }
    followed.add(key);
    if (!last.replaced) return;
    unpinConversation(coordinatorSlot(origin));
    if (origin.workerId === getActiveDaemon().id) await refreshBots(port, origin.projectId);
    announce(project, last);
  } catch (error) {
    // The project is gone from that worker. Anything else is tried again at the next refresh.
    if (error instanceof ApiRequestError && error.status === 404) followed.add(key);
    console.warn('[projects/coordinator-sync] could not apply the new coordinator', error);
  } finally {
    running.delete(key);
  }
}

export function useCoordinatorSync(): void {
  const port = useDaemonPort();
  const workers = useSessionWorkerIds();
  const work = useSharedWork();
  const account = work?.account;
  const projects = work?.snapshot?.projects;
  const online = useWorkerSessions((s) => workers.filter((id) => s.workers[id]?.online).join());
  useEffect(() => {
    if (!account) return;
    for (const project of projects ?? []) {
      if (project.coordinatorRevision < 1) continue;
      for (const workerId of workers) {
        const projectId = boundProject(account, project, workerId);
        if (projectId) void follow({ workerId, projectId }, account, project, port);
      }
    }
  }, [account, projects, workers, online, port]);
}
