import { createCloudWorkersApi } from '@qlan-ro/mainframe-client-core/api/cloud-workers';
import type { DaemonTarget } from '@qlan-ro/mainframe-types';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useCloudAccount } from '../cloud/account';
import { boundProject } from '../cloud/workspace';
import { knownWorkspace } from './known-workspaces';
import { connectWorkspace, isWorkspace, openedFrom } from './workspace-access';
import { enterWorkspace } from './workspace-project';

/** Goes back to a project worker, through Cloud's current answer about the project and the worker. */
export async function reopenWorkspace(
  id: string,
  change: (target: DaemonTarget) => Promise<void>,
  isCurrent: () => boolean = () => true,
) {
  const known = knownWorkspace(id);
  const { account } = useCloudAccount.getState();
  if (!account) throw new Error('Sign in to Mainframe Cloud to open this project worker.');
  if (!known) throw new Error('You no longer have access to this project worker.');
  const [project, worker] = await Promise.all([
    account.api.project(known.projectId),
    createCloudWorkersApi(account.transport, known.projectId).get(known.id),
  ]);
  if (project.membershipId !== known.membershipId || worker.workspaceId !== known.workspaceId)
    throw new Error('This project worker changed. Refresh the project and choose it again.');
  if (!isCurrent()) return;
  // One project worker at a time: the next one is entered from where the open one was.
  const from = openedFrom(getActiveDaemon().id);
  if (from) await change(from);
  const localId = boundProject(account, project) ?? undefined;
  await connectWorkspace(worker, account, async (target) => {
    if (!isWorkspace(target.id)) return change(target);
    if (!isCurrent()) throw new Error('Something else was opened.');
    await enterWorkspace({ account, project }, target, localId, change);
  });
}
