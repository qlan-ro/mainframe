import { create } from 'zustand';
import type { CloudMember, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { createCloudBotsApi, type SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import { createCloudWorkersApi, type CloudWorker } from '@qlan-ro/mainframe-client-core/api/cloud-workers';
import { useCloudAccount, type Account } from '../cloud/account';
import { keepDrafts } from './drafts';
import { accessLost } from './gateway';

export type SharedProject = {
  project: CloudProject;
  bots: SharedBot[];
  members: CloudMember[];
  workers: CloudWorker[];
};

type Directory = {
  account: Account | null;
  status: 'idle' | 'loading' | 'ready' | 'failed';
  projects: SharedProject[];
};

const EMPTY: Directory = { account: null, status: 'idle', projects: [] };
export const useSharedDirectory = create<Directory>(() => EMPTY);
let request = 0;

useCloudAccount.subscribe((next, prior) => {
  if (next.account === prior.account) return;
  request++;
  useSharedDirectory.setState({ ...EMPTY, account: next.account }, true);
});

async function loadProject(account: Account, project: CloudProject): Promise<SharedProject | null> {
  const bots = createCloudBotsApi(account.transport, project.id);
  const workers = createCloudWorkersApi(account.transport, project.id);
  try {
    const [list, members, granted] = await Promise.all([
      bots.list(),
      account.api.members(project.id).catch(() => []),
      workers.list().catch(() => []),
    ]);
    return { project, bots: list.filter((b) => b.projectId === project.id), members, workers: granted };
  } catch (error) {
    if (accessLost(error)) return null;
    throw error;
  }
}

export async function refreshSharedDirectory() {
  const account = useCloudAccount.getState().account;
  if (!account) return;
  const revision = ++request;
  const current = () =>
    revision === request && !account.signal.aborted && useSharedDirectory.getState().account === account;
  if (useSharedDirectory.getState().status !== 'ready') useSharedDirectory.setState({ status: 'loading' });
  try {
    const projects = await account.api.projects();
    const loaded = await Promise.all(projects.map((project) => loadProject(account, project)));
    if (current())
      settle(
        account,
        'ready',
        loaded.filter((p) => p !== null),
      );
  } catch (error) {
    if (!current()) return;
    settle(account, 'failed', accessLost(error) ? [] : useSharedDirectory.getState().projects);
  }
}

function settle(account: Account, status: 'ready' | 'failed', projects: SharedProject[]) {
  keepDrafts(([profileId, projectId, membershipId, botId]) =>
    Boolean(profileId === account.profile.id && findSharedBot(projects, projectId!, membershipId!, botId!)),
  );
  useSharedDirectory.setState({ status, projects });
}

export function findSharedBot(
  projects: readonly SharedProject[],
  projectId: string,
  membershipId: string,
  botId: string,
) {
  const entry = projects.find((p) => p.project.id === projectId && p.project.membershipId === membershipId);
  const bot = entry?.bots.find((b) => b.id === botId && b.projectId === projectId);
  return entry && bot ? { entry, bot } : undefined;
}

export function personName(entry: SharedProject, membershipId: string) {
  if (membershipId === entry.project.membershipId) return 'You';
  return entry.members.find((m) => m.membershipId === membershipId)?.name ?? 'Project member';
}

export function audienceText(entry: SharedProject, workerId: string) {
  const worker = entry.workers.find((w) => w.id === workerId);
  const base = `Everyone with access to ${worker?.name ?? 'its project worker'}`;
  const ids = worker?.grantedMembershipIds;
  if (!ids?.length) return base;
  const names = ids.map((id) => entry.members.find((m) => m.membershipId === id)?.name ?? 'Project member');
  return `${base}: ${names.join(', ')}`;
}
