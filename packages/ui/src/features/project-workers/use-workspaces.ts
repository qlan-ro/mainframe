import { useEffect, useState } from 'react';
import { createCloudWorkersApi, type CloudWorker } from '@qlan-ro/mainframe-client-core/api/cloud-workers';
import type { DaemonTarget } from '@qlan-ro/mainframe-types';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useSharedWork, projectAccess } from '../cloud/workspace';
import { useDaemonSwitch } from '../daemon/active-daemon-context';
import type { SwitchOptions } from '../daemon/switch-options';
import { enterWorkspace } from './workspace-project';
import { connectWorkspace, isWorkspace, liveWorkspace } from './workspace-access';
import { useDraftConfig } from '../sessions/runtime/draft-config';
import type { Account } from '../cloud/account';

type Listing = { member: string; account: Account; workers: CloudWorker[] };
export function useGranted(localId?: string) {
  const work = useSharedWork(localId);
  const [listing, show] = useState<Listing>();
  const account = work?.account;
  const project = work?.project;
  useEffect(() => {
    if (!account || !project || isWorkspace(getActiveDaemon().id)) return;
    let current = true;
    void createCloudWorkersApi(account.transport, project.id)
      .list()
      .then(
        (workers) => {
          if (current)
            show({
              member: project.membershipId,
              account,
              workers: workers.filter((w) => w.workspaceId && !w.retiredAt && w.projectId === project.id),
            });
        },
        () => {
          if (current) show(undefined);
        },
      );
    return () => {
      current = false;
    };
  }, [account, project]);
  if (!listing || listing.account !== account || listing.member !== project?.membershipId) return;
  return listing;
}

export function useWorkspaces(threadId: string) {
  const localId = useDraftConfig(threadId)?.projectId ?? undefined;
  const listing = useGranted(localId);
  const change = useDaemonSwitch();
  const current = liveWorkspace(getActiveDaemon().id);
  const options = (current ? [current] : (listing?.workers ?? [])).map((worker) => ({
    id: 'workspace:' + worker.workspaceId,
    kind: 'remote' as const,
    label: worker.name,
    worker,
  }));
  async function open(id: string, how?: SwitchOptions) {
    const access = localId && projectAccess(localId);
    const chosen = options.find((option) => option.id === id);
    if (
      !localId ||
      !access ||
      !listing ||
      !chosen ||
      !change ||
      access.account !== listing.account ||
      access.project.membershipId !== listing.member
    )
      throw new Error('Refresh this project and choose a worker again.');
    const check = async (target: DaemonTarget) => {
      if (isWorkspace(target.id) && projectAccess(localId)?.project.membershipId !== listing.member)
        throw new Error('Project access changed.');
      if (isWorkspace(target.id)) await enterWorkspace(access, target, localId, (t) => change(t, how));
      else await change(target);
    };
    await connectWorkspace(chosen.worker, listing.account, check);
  }
  return { options, open };
}
