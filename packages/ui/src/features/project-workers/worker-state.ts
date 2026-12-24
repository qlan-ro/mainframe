import { CloudError, type CloudMember } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudWorker, CloudWorkersApi } from '@qlan-ro/mainframe-client-core/api/cloud-workers';
import { transientCloudFailure } from '../cloud/transient';

export type WorkerSource = { api: CloudWorkersApi; members: () => Promise<CloudMember[]> };
export type WorkerRoster = { kind: 'ready'; workers: CloudWorker[]; members: CloudMember[] };
export type WorkerView = WorkerRoster | { kind: 'error'; message: string };
export type WorkerChange = { worker: CloudWorker; requestId: string } & (
  { kind: 'retire' } | { kind: 'grant' | 'revoke'; member: CloudMember }
);

/** Thrown when Cloud answers for a worker that no longer matches the one the member chose. */
export class WorkerChanged extends Error {}

/** `uncertain`: no definite answer, so the request may have landed and may be retried unchanged. */
export type WorkerFailure = 'denied' | 'changed' | 'rejected' | 'uncertain';

export function workerFailure(error: unknown): WorkerFailure {
  if (error instanceof WorkerChanged) return 'changed';
  if (!(error instanceof CloudError) || error.status < 400 || transientCloudFailure(error)) return 'uncertain';
  if (error.status === 401 || error.status === 403) return 'denied';
  if (error.status === 404 || error.status === 409) return 'changed';
  return 'rejected';
}

export async function loadWorkers(source: WorkerSource, owner: boolean): Promise<WorkerView> {
  try {
    const [workers, members] = await Promise.all([source.api.list(), owner ? source.members() : []]);
    return { kind: 'ready', workers: workers.filter((worker) => !worker.retiredAt), members };
  } catch (error) {
    const unavailable = workerFailure(error) === 'denied' || (error instanceof CloudError && error.status === 404);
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
  const failure = workerFailure(error);
  if (failure === 'denied') {
    return { kind: 'error', message: 'You no longer have permission to manage project workers.' };
  }
  if (failure === 'changed') {
    return {
      kind: 'error',
      message: 'This worker changed in the meantime. Retry to see the current list, then make your change again.',
    };
  }
}
