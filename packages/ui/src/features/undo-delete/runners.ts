/** How each kind is deleted for good. A runner rejects when the thing is still there. */
import { ApiRequestError } from '@qlan-ro/mainframe-client-core/api/http';
import { CloudError } from '@qlan-ro/mainframe-client-core/api/cloud';
import { createCloudKnowledgeApi } from '@qlan-ro/mainframe-client-core/api/cloud-knowledge';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { rememberKnowledge } from '../cloud/project-knowledge';
import { sharedAccess } from '../cloud/workspace';
import { workerApi } from '../projects/placement/worker-client';
import { unregisterSideChat } from '../side-chat/side-chat-ids';
import type { DeletedKind, PendingDelete } from './pending';

/** The account it needs is not back yet. */
export class NotYet extends Error {}

const missing = (error: unknown) =>
  (error instanceof ApiRequestError || error instanceof CloudError) && error.status === 404;

/** Someone else or an earlier try deleted it first: that is what was asked for. */
const unlessMissing = (request: Promise<unknown>) =>
  request.catch((error: unknown) => {
    if (!missing(error)) throw error;
  });

async function removeSharedNote({ scope, key, member }: PendingDelete) {
  const access = sharedAccess(scope);
  // Signed out, or as someone else: it waits for the account that removed it.
  if (access?.project.membershipId !== member) throw new NotYet();
  const api = createCloudKnowledgeApi(access!.account.transport, access!.project.id);
  await unlessMissing(api.remove(key).then((notes) => rememberKnowledge(access!, notes)));
}

export const runners: Record<DeletedKind, (item: PendingDelete) => Promise<unknown>> = {
  task: async ({ worker, key }) => unlessMissing((await workerApi(worker)).removeTask(key)),
  tag: async ({ worker, key }) => unlessMissing((await workerApi(worker)).sessions.tags.remove(key)),
  draft: async ({ worker, scope, key }) => unlessMissing((await workerApi(worker)).drafts.remove(scope, key)),
  'side-chat': async ({ worker, key }) => {
    await unlessMissing((await workerApi(worker)).sessions.discard(key));
    if (getActiveDaemon().id === worker) unregisterSideChat(key);
  },
  note: removeSharedNote,
};
