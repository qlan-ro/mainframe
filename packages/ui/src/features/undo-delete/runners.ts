/** How each kind is deleted for good. A runner rejects when the thing is still there. */
import { ApiRequestError } from '@qlan-ro/mainframe-client-core/api/http';
import { CloudError } from '@qlan-ro/mainframe-client-core/api/cloud';
import { createCloudKnowledgeApi } from '@qlan-ro/mainframe-client-core/api/cloud-knowledge';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { isWorkspace } from '@/lib/daemon/workspace';
import { rememberKnowledge } from '../cloud/project-knowledge';
import { sharedAccess } from '../cloud/workspace';
import { daemonTarget, reloadRemoteDaemons, remoteDaemonsLoaded } from '../daemon/use-daemon-registry';
import { LOCAL_WORKER } from '../projects/placement/placement-store';
import { workerApi, WorkerOffline } from '../projects/placement/worker-client';
import { unregisterSideChat } from '../side-chat/side-chat-ids';
import type { DeletedKind, PendingDelete } from './pending';

/** The account or the list of workers it needs is not back yet. */
export class NotYet extends Error {}

const missing = (error: unknown) =>
  (error instanceof ApiRequestError || error instanceof CloudError) && error.status === 404;

/** Someone else or an earlier try deleted it first: that is what was asked for. */
const unlessMissing = (request: Promise<unknown>) =>
  request.catch((error: unknown) => {
    if (!missing(error)) throw error;
  });

/** Nobody answered: the worker sleeps, or its connection is still starting. SSH failures are no `Error`. */
export const unanswered = (error: unknown) =>
  error instanceof WorkerOffline ||
  !(error instanceof Error) ||
  (error instanceof ApiRequestError && [502, 503, 504].includes(error.status));

/** Right after a start, a worker that isn't known yet is no worker that is gone. */
async function reach(worker: string) {
  if (worker !== getActiveDaemon().id && !isWorkspace(worker)) {
    if (worker === LOCAL_WORKER && !(await daemonTarget(worker))) throw new NotYet();
    if (worker !== LOCAL_WORKER && !remoteDaemonsLoaded()) {
      await reloadRemoteDaemons();
      if (!remoteDaemonsLoaded()) throw new NotYet();
    }
  }
  return workerApi(worker);
}

async function removeSharedNote({ scope, key, member }: PendingDelete) {
  const access = sharedAccess(scope);
  // Signed out, or as someone else: it waits for the account that removed it.
  if (access?.project.membershipId !== member) throw new NotYet();
  const api = createCloudKnowledgeApi(access!.account.transport, access!.project.id);
  await unlessMissing(api.remove(key).then((notes) => rememberKnowledge(access!, notes)));
}

export const runners: Record<DeletedKind, (item: PendingDelete) => Promise<unknown>> = {
  task: async ({ worker, key }) => unlessMissing((await reach(worker)).removeTask(key)),
  tag: async ({ worker, key }) => unlessMissing((await reach(worker)).sessions.tags.remove(key)),
  draft: async ({ worker, scope, key }) => unlessMissing((await reach(worker)).drafts.remove(scope, key)),
  'side-chat': async ({ worker, key }) => {
    await unlessMissing((await reach(worker)).sessions.discard(key));
    if (getActiveDaemon().id === worker) unregisterSideChat(key);
  },
  note: removeSharedNote,
};
