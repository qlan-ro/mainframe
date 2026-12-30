import { transientCloudFailure } from './transient';
import { anyOnScreen, setProjectRevisions } from './project-poll';
import { forgetKnowledge } from './project-knowledge';
import { useEffect } from 'react';
import { create } from 'zustand';
import type { CloudWorkspace, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudWorkspaceUpdate } from '@qlan-ro/mainframe-client-core/api/cloud-workspace';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { mfToast } from '@/lib/toast';
import { followOtherWindows, restoreCloudSession, useCloudAccount, type Account } from './account';
import { followEndedTrust } from './ended-trust';
import { howItEnded, rememberProjects } from './known';
import { followNotices, noteLostAccess, noticesCursor, receiveNotices } from './notices';

type Binding = Pick<CloudProject, 'id' | 'membershipId'>;

type Shared = {
  draftMemberships?: Binding[];
  account: Account | null;
  snapshot?: CloudWorkspace;
  /** The last snapshot, during an outage. Only what is already open reads it, and it never grants access. */
  held?: CloudWorkspace;
  /** Names `snapshot` to Cloud, which then answers only when something in it changed. */
  revision?: string;
  failed: boolean;
  /** The last refresh failed because Cloud couldn't be reached, not because it refused. */
  offline?: boolean;
  openIssue?: { id: string; membershipId: string };
};
const initial: Shared = { account: null, failed: false };
const useShared = create<Shared>(() => initial);
const bindingListeners = new Set<() => void>();
export function subscribeProjectLinks(listener: () => void) {
  const account = useCloudAccount.subscribe(listener);
  const projects = useShared.subscribe(listener);
  bindingListeners.add(listener);
  window.addEventListener('storage', listener);
  return () => {
    account();
    projects();
    bindingListeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}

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
    const live = { snapshot, held: undefined, failed: false, offline: false };
    useShared.setState({ account, revision, draftMemberships, ...live });
    setProjectRevisions(update.projectRevisions);
  } catch (error) {
    if (ticket === request && !account.signal.aborted) {
      forgetKnowledge(account, []);
      const current = useShared.getState();
      const offline = transientCloudFailure(error);
      const kept = current.account === account && offline ? current : undefined;
      useShared.setState({
        account,
        snapshot: undefined,
        held: kept?.snapshot ?? kept?.held,
        draftMemberships: kept?.draftMemberships,
        failed: true,
        offline,
        openIssue: kept?.openIssue,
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
    const stops = [followOtherWindows(), followNotices(), followEndedTrust()];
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
      setProjectRevisions({});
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

export function bindLocalProject(account: Account, project: Binding, localId: string, workerId?: string) {
  account.signal.throwIfAborted();
  localStorage.setItem(bindingKey(account, project, workerId), localId);
  bindingListeners.forEach((listener) => listener());
}

/** Opens an issue in its project's list, or closes the open one. */
export function showIssue(openIssue?: Shared['openIssue']) {
  useShared.setState({ openIssue });
}

export function useSharedWork(localId?: string) {
  const account = useCloudAccount((s) => s.account);
  const state = useShared();
  if (!account) return null;
  const { snapshot, held, failed, offline, openIssue } = state.account === account ? state : initial;
  const open = snapshot ?? held;
  const openProject = localId ? open?.projects.find((p) => boundProject(account, p) === localId) : undefined;
  return {
    account,
    snapshot,
    failed,
    offline,
    project: snapshot && openProject,
    /** The same as `snapshot` and `project`, but still there during an outage, for what is already on screen. */
    open,
    openProject,
    openIssue: openProject && openProject.membershipId === openIssue?.membershipId ? openIssue.id : undefined,
  };
}

export function projectAccess(localId: string, workerId?: string) {
  const account = useCloudAccount.getState().account;
  if (!account) return null;
  const current = useShared.getState();
  if (current.account !== account || !current.snapshot) return undefined;
  const project = current.snapshot.projects.find((p) => boundProject(account, p, workerId) === localId);
  return project ? { account, project } : null;
}

/** The same by the shared project's own id. `null` when this account isn't in it. */
export function sharedAccess(projectId: string) {
  const account = useCloudAccount.getState().account;
  const current = useShared.getState();
  if (!account || current.account !== account || !current.snapshot) return undefined;
  const project = current.snapshot.projects.find((p) => p.id === projectId);
  return project ? { account, project } : null;
}

/** This person's seat in a shared project, as Cloud last said. */
export function seatIn(account: Account, projectId: string) {
  const { account: current, draftMemberships } = useShared.getState();
  return current === account ? draftMemberships?.find((p) => p.id === projectId)?.membershipId : undefined;
}

/** Cloud last said that this person still has this seat in a shared project. */
export function holdsSeat(account: Account, membershipId: string) {
  const { account: current, snapshot } = useShared.getState();
  return current === account && !!snapshot?.projects.some((p) => p.membershipId === membershipId);
}

export function hasLocalBinding(localId: string, workerId?: string) {
  const account = useCloudAccount.getState().account;
  return account ? hasBinding(account, localId, workerId) : false;
}

/** Without a `person`, whether anyone on this device linked it, which outlasts signing out. */
export function hasBinding(person: Person | null, localId: string, workerId = getActiveDaemon().id) {
  const owner = person ? [person.profile.id] : [];
  const prefix = 'mf:project-link:' + JSON.stringify([workerId, ...owner]).slice(0, -1) + ',';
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

/** How this person ended the shared project behind a local one here. */
export function endedBy(person: Person, localId: string) {
  const here = linkedSeats(person).filter((s) => s.workerId === getActiveDaemon().id && s.localId === localId);
  return here.map(({ membershipId }) => howItEnded(membershipId)).find(Boolean);
}

/** The Cloud project behind each linked local one, on every worker this person used, by `copyKey`. */
export function linkedCopies(person: Person, projects: readonly Binding[]) {
  const seats = new Map(projects.map((p) => [p.id, p.membershipId]));
  // Someone who left and joined again has a new copy. The one from before stays private.
  const live = linkedSeats(person).filter((s) => (seats.get(s.projectId) ?? s.membershipId) === s.membershipId);
  return new Map(live.map(({ workerId, localId, projectId }) => [copyKey(workerId, localId), projectId]));
}

export function useDraftMemberships() {
  const account = useCloudAccount((state) => state.account);
  const memberships = useShared((state) => (state.account === account ? state.draftMemberships : undefined));
  return { account, memberships };
}
