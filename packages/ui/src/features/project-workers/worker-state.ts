import { CloudError, type CloudMember } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudWorker, CloudWorkersApi } from '@qlan-ro/mainframe-client-core/api/cloud-workers';

export type WorkerSource = { api: CloudWorkersApi; members: () => Promise<CloudMember[]> };
export type WorkerRoster = { kind: 'ready'; workers: CloudWorker[]; members: CloudMember[] };
export type WorkerView = WorkerRoster | { kind: 'error'; message: string; changed?: boolean };
export type WorkerChange = { worker: CloudWorker; requestId: string } & (
  { kind: 'retire' } | { kind: 'grant' | 'revoke'; member: CloudMember }
);

function denied(error: unknown) {
  return error instanceof CloudError && (error.status === 401 || error.status === 403);
}

export async function loadWorkers(source: WorkerSource, owner: boolean): Promise<WorkerView> {
  try {
    const [workers, members] = await Promise.all([source.api.list(), owner ? source.members() : []]);
    return { kind: 'ready', workers: workers.filter((worker) => !worker.retiredAt), members };
  } catch (error) {
    const unavailable = denied(error) || (error instanceof CloudError && error.status === 404);
    return {
      kind: 'error',
      message: unavailable ? 'You no longer have access to these project workers.' : 'Couldn’t load project workers.',
    };
  }
}

export function saveWorkerChange(api: CloudWorkersApi, change: WorkerChange) {
  const edit = { revision: change.worker.revision, requestId: change.requestId };
  return change.kind === 'retire'
    ? api.retire(change.worker.id, edit)
    : api.setGrant(change.worker.id, {
        ...edit,
        membershipId: change.member.membershipId,
        granted: change.kind === 'grant',
      });
}

export function workerChangeError(error: unknown): (WorkerView & { kind: 'error' }) | undefined {
  if (denied(error)) {
    return { kind: 'error', message: 'You no longer have permission to manage project workers.' };
  }
  if (error instanceof CloudError && (error.status === 404 || error.status === 409)) {
    return { kind: 'error', changed: true, message: 'Worker access changed. Refresh and review the change again.' };
  }
}
