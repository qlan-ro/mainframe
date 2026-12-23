import { useEffect, useMemo } from 'react';
import { create } from 'zustand';
import type { CloudMember, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { createCloudSharesApi, type CloudShare } from '@qlan-ro/mainframe-client-core/api/cloud-shares';
import type { ChatShareStatus } from '@qlan-ro/mainframe-types';
import type { Account } from '../cloud/account';
import { transientCloudFailure } from '../cloud/transient';
import { formatShareError } from '../shared-sessions';
import { links } from './links';
import type { ShareScope } from './scope';

export interface ProjectShares {
  status: 'loading' | 'ready' | 'failed';
  shares: CloudShare[];
  members: CloudMember[];
  error: string;
}

const LOADING: ProjectShares = { status: 'loading', shares: [], members: [], error: '' };
const POLL_MS = 10000;

const useLists = create<Record<string, ProjectShares>>(() => ({}));
const watchers = new Map<string, { count: number; stop: () => void }>();
const revisions = new Map<string, number>();

type Seat = Pick<ShareScope, 'account' | 'project' | 'member'>;
const keyOf = ({ account, project, member }: Seat) => JSON.stringify([account.profile.id, project, member]);

/** The one place a share client is built, for the lists, the dialog and the viewer alike. */
export function sharesApi({ account, project }: ShareScope) {
  return createCloudSharesApi(account.transport, project);
}

/** Reads the project's shares again. Rejects when Cloud can't answer; the last list stays unless access ended. */
export async function refreshShares(scope: ShareScope): Promise<CloudShare[]> {
  const key = keyOf(scope);
  const revision = (revisions.get(key) ?? 0) + 1;
  revisions.set(key, revision);
  const latest = () => revisions.get(key) === revision && !scope.account.signal.aborted;
  const api = sharesApi(scope);
  try {
    const [shares, members] = await Promise.all([api.list(), api.members()]);
    if (latest()) useLists.setState({ [key]: { status: 'ready', shares, members, error: '' } });
    return shares;
  } catch (error) {
    const last = useLists.getState()[key];
    if (latest() && !(last?.status === 'ready' && transientCloudFailure(error)))
      useLists.setState({
        [key]: { ...LOADING, status: 'failed', error: formatShareError(error, 'Couldn’t load shared sessions.') },
      });
    throw error;
  }
}

function watch(scope: ShareScope) {
  const key = keyOf(scope);
  const refresh = () => {
    if (!document.hidden) void refreshShares(scope).catch(() => undefined);
  };
  const current = watchers.get(key);
  if (current) current.count++;
  else {
    const timer = setInterval(refresh, POLL_MS);
    window.addEventListener('focus', refresh);
    const stop = () => {
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
      revisions.set(key, (revisions.get(key) ?? 0) + 1);
      useLists.setState({ [key]: LOADING });
    };
    watchers.set(key, { count: 1, stop });
    void refreshShares(scope).catch(() => undefined);
  }
  return () => {
    const watcher = watchers.get(key);
    if (!watcher || --watcher.count > 0) return;
    watchers.delete(key);
    watcher.stop();
  };
}

/** The live shares this person can see in the project, kept current while anything shows them. */
export function useProjectShares(scope: ShareScope | undefined): ProjectShares {
  const { localId, account, project, projectName, member } = scope ?? {};
  const stable = useMemo(
    () =>
      localId && account && project && member
        ? { localId, account, project, projectName: projectName ?? '', member }
        : undefined,
    [localId, account, project, projectName, member],
  );
  useEffect(() => (stable ? watch(stable) : undefined), [stable]);
  return useLists((lists) => (stable ? lists[keyOf(stable)] : undefined)) ?? LOADING;
}

/** The live shares of any project as last read. Nothing for one that no screen shows. */
export function useProjectShareLists(account: Account | undefined) {
  const lists = useLists();
  return ({ id, membershipId }: Pick<CloudProject, 'id' | 'membershipId'>) => {
    const list = account && lists[keyOf({ account, project: id, member: membershipId })];
    return list?.status === 'ready' ? list.shares : undefined;
  };
}

/** The live share one of this worker's chats is published under. Until the worker has answered, as this device knows it. */
export function shareOfChat(
  shares: readonly CloudShare[],
  scope: ShareScope,
  chatId: string,
  status: ChatShareStatus | undefined,
): CloudShare | undefined {
  if (status?.state === 'stopped') return undefined;
  const source = status?.state === 'live' ? status.sourceId : undefined;
  const id = links('shares', scope).get(chatId);
  return shares.find((share) => share.ownerId === scope.member && (share.sourceId === source || share.id === id));
}
