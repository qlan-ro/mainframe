import { create } from 'zustand';
import type { CloudMember, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { createCloudBotsApi, type SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import {
  createCloudHandoffsApi,
  isOpenOffer,
  type CloudHandoffOffer,
} from '@qlan-ro/mainframe-client-core/api/cloud-handoffs';
import { createCloudWorkersApi, type CloudWorker } from '@qlan-ro/mainframe-client-core/api/cloud-workers';
import { useCloudAccount, type Account } from '../cloud/account';
import { keepDrafts } from './drafts';
import { accessLost } from './gateway';

export type SharedProject = {
  project: CloudProject;
  bots: SharedBot[];
  /** Bots the owner removed, whose conversations can still be read. */
  removed: SharedBot[];
  /** Chats offered to this person, until they are theirs. */
  offers: CloudHandoffOffer[];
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
    const [list, removed, offers, members, granted] = await Promise.all([
      bots.list(),
      bots.removed().catch(() => []),
      createCloudHandoffsApi(account.transport, project.id)
        .list()
        .catch(() => []),
      account.api.members(project.id).catch(() => []),
      workers.list().catch(() => []),
    ]);
    return {
      project,
      bots: list.filter((b) => b.projectId === project.id && !b.removedAt),
      removed: removed.filter((b) => b.projectId === project.id && b.removedAt),
      offers: offers.filter((offer) => offer.recipientId === project.membershipId && isOpenOffer(offer)),
      members,
      workers: granted,
    };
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
    if (accessLost(error)) settle(account, 'failed', []);
    // An unanswered read says nothing about access, so it costs no draft.
    else useSharedDirectory.setState({ status: 'failed' });
  }
}

function settle(account: Account, status: 'ready' | 'failed', projects: SharedProject[]) {
  keepDrafts(([profileId, projectId, membershipId, botId]) => {
    if (profileId !== account.profile.id) return true;
    const found = findSharedBot(projects, projectId!, membershipId!, botId!);
    return found !== undefined && !found.bot.removedAt;
  });
  useSharedDirectory.setState({ status, projects });
}

export function findSharedBot(
  projects: readonly SharedProject[],
  projectId: string,
  membershipId: string,
  botId: string,
) {
  const entry = projects.find((p) => p.project.id === projectId && p.project.membershipId === membershipId);
  const bot = [...(entry?.bots ?? []), ...(entry?.removed ?? [])].find(
    (b) => b.id === botId && b.projectId === projectId,
  );
  return entry && bot ? { entry, bot } : undefined;
}

export function personName(entry: SharedProject, membershipId: string) {
  if (membershipId === entry.project.membershipId) return 'You';
  return entry.members.find((m) => m.membershipId === membershipId)?.name ?? 'Project member';
}

export async function declineOffer({ projectId, id }: CloudHandoffOffer) {
  const account = useCloudAccount.getState().account;
  if (!account) throw new Error('Sign in to Mainframe Cloud first.');
  try {
    await createCloudHandoffsApi(account.transport, projectId).decline(id);
  } finally {
    void refreshSharedDirectory();
  }
}
