import { transientCloudFailure } from './transient';
import { anyOnScreen, setProjectRevisions } from './project-poll';
import { forgetKnowledge } from './project-knowledge';
import { useEffect } from 'react';
import { create } from 'zustand';
import type { CloudWorkspace, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudWorkspaceUpdate } from '@qlan-ro/mainframe-client-core/api/cloud-workspace';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { createNamedProject } from '@/lib/api/projects';
import { reloadProjects, useProjectsStore } from '@/store/projects';
import { mfToast } from '@/lib/toast';
import { followOtherWindows, restoreCloudSession, useCloudAccount, type Account } from './account';
import { rememberProjects } from './known';
import { followNotices, noteLostAccess, noticesCursor, receiveNotices } from './notices';

type Binding = Pick<CloudProject, 'id' | 'membershipId'>;

type Shared = {
  draftMemberships?: Binding[];
  account: Account | null;
  snapshot?: CloudWorkspace;
  /** Names `snapshot` to Cloud, which then answers only when something in it changed. */
  revision?: string;
  failed: boolean;
  /** The last refresh failed because Cloud couldn't be reached, not because it refused. */
  offline?: boolean;
  openIssue?: { id: string; membershipId: string };
};
const initial: Shared = { account: null, failed: false };
const useShared = create<Shared>(() => initial);
let request = 0;
let loading = false;
let askedAt = 0;
/** What is on screen has to go soon after access to it ends. */
const ON_SCREEN_MS = 10_000;
const AWAY_MS = 15_000;

function reportLostAccess(projects: CloudProject[]) {
  for (const { name } of projects)
    mfToast.info('You no longer have access to ' + name, {
      description:
        'Its shared work is gone from this app. Your forks move to No project, and your other sessions and files stay.',
    });
}

/** Projects are copied even when nothing changed: whoever reads more about a project reads it again with them. */
function applied({ snapshot }: Shared, update: CloudWorkspaceUpdate): CloudWorkspace {
  const latest = update.unchanged ? snapshot : update;
  if (!latest) throw new Error('Cloud left out the workspace.');
  return { projects: latest.projects.map((project) => ({ ...project })), issues: latest.issues };
}

async function readWorkspace(account: Account) {
  const { id } = account.profile;
  const current = useShared.getState();
  const known = current.account === account && current.snapshot ? current.revision : undefined;
  return account.api.workspace({ revision: known, since: noticesCursor(id) });
}

export async function refreshCloud() {
  const account = useCloudAccount.getState().account;
  if (!account) return;
  const ticket = ++request;
  loading = true;
  askedAt = Date.now();
  try {
    const update = await readWorkspace(account);
    if (ticket !== request || account.signal.aborted) return;
    const snapshot = applied(useShared.getState(), update);
    forgetKnowledge(account, snapshot.projects);
    receiveNotices(account.profile.id, update);
    const lost = rememberProjects(account.profile, snapshot.projects);
    noteLostAccess(account.profile.id, lost);
    reportLostAccess(lost);
    const draftMemberships = snapshot.projects.map(({ id, membershipId }) => ({ id, membershipId }));
    const { revision } = update;
    useShared.setState({ account, snapshot, revision, draftMemberships, failed: false, offline: false });
    setProjectRevisions(update.projectRevisions);
  } catch (error) {
    if (ticket === request && !account.signal.aborted) {
      forgetKnowledge(account, []);
      const current = useShared.getState();
      const offline = transientCloudFailure(error);
      const draftMemberships = current.account === account && offline ? current.draftMemberships : undefined;
      useShared.setState({
        account,
        snapshot: undefined,
        draftMemberships,
        failed: true,
        offline,
        openIssue: undefined,
      });
    }
  } finally {
    if (ticket === request) loading = false;
  }
}

export function CloudSync() {
  const account = useCloudAccount((s) => s.account);
  useEffect(() => {
    void restoreCloudSession();
    const stops = [followOtherWindows(), followNotices()];
    return () => stops.forEach((stop) => stop());
  }, []);
  useEffect(() => {
    useShared.setState(initial, true);
    if (!account) return;
    const refresh = () => {
      if (!loading && !document.hidden) void refreshCloud();
    };
    void refreshCloud();
    const timer = setInterval(() => {
      if (Date.now() - askedAt >= (anyOnScreen() ? ON_SCREEN_MS : AWAY_MS)) refresh();
    }, 5000);
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    window.addEventListener('offline', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      forgetKnowledge(account, []);
      request++;
      loading = false;
      setProjectRevisions();
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
      window.removeEventListener('offline', refresh);
      document.removeEventListener('visibilitychange', refresh);
      useShared.setState(initial, true);
    };
  }, [account]);
  return null;
}

type Person = { profile: Pick<Account['profile'], 'id'> };

function bindingKey(account: Person, project: Binding, workerId = getActiveDaemon().id) {
  return 'mf:project-link:' + JSON.stringify([workerId, account.profile.id, project.id, project.membershipId]);
}

/** The local copy of a Cloud project, on the active worker unless another is named. */
export function boundProject(account: Person, project: Binding, workerId?: string) {
  return localStorage.getItem(bindingKey(account, project, workerId));
}

export function bindLocalProject(account: Account, project: CloudProject, localId: string) {
  account.signal.throwIfAborted();
  localStorage.setItem(bindingKey(account, project), localId);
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
  if (live.membershipId !== project.membershipId) throw new Error('Project access changed. Reopen My Work.');
  const id = boundProject(account, project);
  if (id) {
    if (!useProjectsStore.getState().listed) await reloadProjects(port);
    check();
    const { listed, projects } = useProjectsStore.getState();
    if (!listed) throw new Error('Couldn’t load projects on this worker.');
    if (projects.some((p) => p.id === id)) return id;
  }
  const local = await createNamedProject(port, live.name, []);
  check();
  bindLocalProject(account, project, local.id);
  await reloadProjects(port);
  check();
  return local.id;
}

export async function openSharedHome(account: Account, project: CloudProject, port: number, issueId?: string) {
  const key = bindingKey(account, project);
  const pending = opening.get(key) ?? ensurePrivateHome(account, project, port).finally(() => opening.delete(key));
  opening.set(key, pending);
  const id = await pending;
  if (account.signal.aborted || key !== bindingKey(account, project)) return;
  useShared.setState({ openIssue: issueId ? { id: issueId, membershipId: project.membershipId } : undefined });
  return id;
}

export function dismissIssue() {
  useShared.setState({ openIssue: undefined });
}

export function useSharedWork(localId?: string) {
  const account = useCloudAccount((s) => s.account);
  const state = useShared();
  if (!account) return null;
  const { snapshot, failed, offline, openIssue } = state.account === account ? state : initial;
  const project = localId ? snapshot?.projects.find((p) => boundProject(account, p) === localId) : undefined;
  return {
    account,
    snapshot,
    failed,
    offline,
    project,
    openIssue: project && project.membershipId === openIssue?.membershipId ? openIssue.id : undefined,
  };
}

export function projectAccess(localId: string) {
  const account = useCloudAccount.getState().account;
  if (!account) return null;
  const current = useShared.getState();
  if (current.account !== account || !current.snapshot) return undefined;
  const project = current.snapshot.projects.find((p) => boundProject(account, p) === localId);
  return project ? { account, project } : null;
}

/** Cloud last said that this person still has this seat in a shared project. */
export function holdsSeat(account: Account, membershipId: string) {
  const { account: current, snapshot } = useShared.getState();
  return current === account && !!snapshot?.projects.some((p) => p.membershipId === membershipId);
}

export function hasLocalBinding(localId: string) {
  const account = useCloudAccount.getState().account;
  return account ? hasBinding(account, localId) : false;
}

export function hasBinding(person: Person, localId: string) {
  const prefix = 'mf:project-link:' + JSON.stringify([getActiveDaemon().id, person.profile.id]).slice(0, -1) + ',';
  for (let i = 0; i < localStorage.length; i++) {
    const name = localStorage.key(i);
    if (name?.startsWith(prefix) && localStorage.getItem(name) === localId) return true;
  }
  return false;
}

const PREFIX = 'mf:project-link:';
export const copyKey = (workerId: string, localId: string) => JSON.stringify([workerId, localId]);

/** One local project that was linked to a shared one, on whichever worker, under the membership it was linked with. */
export interface LinkedSeat {
  workerId: string;
  localId: string;
  projectId: string;
  membershipId: string;
}

export function linkedSeats(person: Person): LinkedSeat[] {
  const out: LinkedSeat[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const name = localStorage.key(i);
    const localId = name?.startsWith(PREFIX) && localStorage.getItem(name);
    if (!name || !localId) continue;
    const [workerId, profile, projectId, membershipId] = JSON.parse(name.slice(PREFIX.length)) as string[];
    if (workerId && projectId && membershipId && profile === person.profile.id)
      out.push({ workerId, localId, projectId, membershipId });
  }
  return out;
}

/** The Cloud project behind each linked local one, on every worker this person used, by `copyKey`. */
export const linkedCopies = (person: Person) =>
  new Map(linkedSeats(person).map(({ workerId, localId, projectId }) => [copyKey(workerId, localId), projectId]));

export function useDraftMemberships() {
  const account = useCloudAccount((state) => state.account);
  const memberships = useShared((state) => (state.account === account ? state.draftMemberships : undefined));
  return { account, memberships };
}
