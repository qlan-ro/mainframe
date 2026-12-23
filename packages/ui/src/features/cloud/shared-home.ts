/** A shared project's private home: a local project on one of this person's own workers, made the first time it opens. */
import type { CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { createNamedProject } from '@/lib/api/projects';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { reloadProjects, useProjectsStore } from '@/store/projects';
import { liveWorkspace, isWorkspace } from '../project-workers/workspace-access';
import { isPaired, type SwitchToWorker } from '../projects/placement/open-placed';
import { defaultWorkerOf, usePlacement } from '../projects/placement/placement-store';
import { workerApi } from '../projects/placement/worker-client';
import type { Account } from './account';
import { bindLocalProject, boundProject, linkedSeats, showIssue } from './workspace';

export interface HomeArrival {
  port: number;
  switchToWorker: SwitchToWorker;
  /** Turns false once the person has picked something else. */
  isCurrent?: () => boolean;
}

/** One of this person's own workers that has the project already, or else their default one. */
function ownWorker(account: Account, project: CloudProject) {
  const preferred = defaultWorkerOf(usePlacement.getState());
  const homes = linkedSeats(account)
    .filter((s) => s.projectId === project.id && !isWorkspace(s.workerId) && isPaired(s.workerId))
    .map((s) => s.workerId);
  return homes.includes(preferred) ? preferred : (homes[0] ?? preferred);
}

/** Another project's worker belongs to that project's owner, so nothing of this project may be created there. */
async function leaveOtherProject(account: Account, project: CloudProject, to: HomeArrival) {
  const active = getActiveDaemon().id;
  if (!isWorkspace(active) || liveWorkspace(active)?.projectId === project.id) return;
  const api = await workerApi(ownWorker(account, project));
  await api.projects();
  account.signal.throwIfAborted();
  await to.switchToWorker(api.workerId, to.isCurrent);
  if (to.isCurrent?.() !== false && getActiveDaemon().id !== api.workerId)
    throw new Error(`Couldn’t switch to ${api.label}.`);
}

/** The current home first, then the ones from before this person left and joined again. */
function knownHomes(account: Account, project: CloudProject, workerId: string) {
  const seats = linkedSeats(account).filter((s) => s.projectId === project.id && s.workerId === workerId);
  const current = boundProject(account, project);
  return [...(current ? [current] : []), ...seats.map((s) => s.localId)];
}

const opening = new Map<string, Promise<string>>();
async function ensurePrivateHome(account: Account, project: CloudProject, port: number) {
  const worker = getActiveDaemon().id;
  function check() {
    account.signal.throwIfAborted();
    if (getActiveDaemon().id !== worker) throw new Error('The active worker changed.');
  }
  check();
  const live = await account.api.project(project.id);
  check();
  if (live.membershipId !== project.membershipId) throw new Error('Project access changed. Open it again from Home.');
  const known = knownHomes(account, project, worker);
  if (known.length) {
    if (!useProjectsStore.getState().listed) await reloadProjects(port);
    check();
    const { listed, projects } = useProjectsStore.getState();
    if (!listed) throw new Error('Couldn’t load projects on this worker.');
    const id = known.find((home) => projects.some((p) => p.id === home));
    if (id) {
      bindLocalProject(account, project, id);
      return id;
    }
  }
  const local = await createNamedProject(port, live.name, []);
  check();
  bindLocalProject(account, project, local.id);
  await reloadProjects(port);
  check();
  return local.id;
}

/** Answers with the local project, or `undefined` when the person signed out or picked something else meanwhile. */
export async function openSharedHome(account: Account, project: CloudProject, to: HomeArrival, issueId?: string) {
  await leaveOtherProject(account, project, to);
  if (to.isCurrent?.() === false) return;
  const worker = getActiveDaemon().id;
  const key = JSON.stringify([worker, account.profile.id, project.id, project.membershipId]);
  const pending = opening.get(key) ?? ensurePrivateHome(account, project, to.port).finally(() => opening.delete(key));
  opening.set(key, pending);
  const id = await pending;
  if (account.signal.aborted || getActiveDaemon().id !== worker) return;
  showIssue(issueId ? { id: issueId, membershipId: project.membershipId } : undefined);
  return id;
}
