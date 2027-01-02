import { CloudError, cloudRequester } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudShare, CloudShareAudience } from '@qlan-ro/mainframe-client-core/api/cloud-shares';
import { createCloudWorkersApi } from '@qlan-ro/mainframe-client-core/api/cloud-workers';
import { chatShare } from '@/lib/api/chat-share';
import { ApiRequestError, apiBase, request } from '@/lib/api/http';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { holdsSeat } from '../cloud/workspace';
import { isWorkspace, liveWorkspace } from '../project-workers/workspace-access';
import { formatShareError, ShareRolledBack, type ShareControls } from '../shared-sessions';
import type { Frame } from './frames';
import { links } from './links';
import type { ShareScope } from './scope';
import { refreshShares, sharesApi } from './shares';

/** A reply that arrives between reading the session and publishing it makes the worker refuse that reading. */
const READINGS = 5;

async function publishLatest(url: string, ticket: string, sourceId: string) {
  for (let reading = 1; ; reading++) {
    const { revision } = await request<Frame>('GET', url);
    try {
      await request<null>('POST', url, { ticket, sourceId, revision });
      return;
    } catch (error) {
      if (!(error instanceof ApiRequestError) || error.status !== 409) throw error;
      if (reading === READINGS) throw new Error('The session is still changing. Try again when the agent pauses.');
    }
  }
}

function guard({ account, member }: ShareScope) {
  const worker = getActiveDaemon().id;
  return () => {
    if (!holdsSeat(account, member) || getActiveDaemon().id !== worker)
      throw new Error('Project access changed. Reopen this session.');
  };
}

function creator(scope: ShareScope) {
  const worker = getActiveDaemon().id;
  return (audience: CloudShareAudience, requestId: string): Promise<CloudShare> => {
    const source = liveWorkspace(worker);
    if (isWorkspace(worker) && source?.projectId !== scope.project)
      throw new Error('This workspace belongs to a different project.');
    const input = { ...audience, sourceId: 'branch_' + requestId, requestId };
    return source
      ? createCloudWorkersApi(scope.account.transport, scope.project).createShare(source.id, input)
      : sharesApi(scope).create(input);
  };
}

/** What the person who owns a session can do with its share. */
export function shareControls(scope: ShareScope, port: number): ShareControls {
  const { account, localId, project } = scope;
  const check = guard(scope);
  const create = creator(scope);
  const api = sharesApi(scope);
  const published = links('shares', scope);
  const reload = () => refreshShares(scope).catch(() => undefined);
  async function end({ id, sourceId }: CloudShare) {
    const view = `${apiBase(port)}/api/projects/${encodeURIComponent(localId)}/shared-views/${encodeURIComponent(sourceId)}`;
    // The worker stops sending at once and repeats this to Cloud itself, so neither call waits for the other.
    void request<boolean>('DELETE', view).catch(() => undefined);
    try {
      await api.revoke(id);
    } catch (error) {
      if (!(error instanceof CloudError) || error.code !== 'share_not_found') throw error;
    }
    published.forget(id);
  }
  return {
    async share(chatId, audience, requestId) {
      check();
      const url = `${apiBase(port)}/api/projects/${encodeURIComponent(localId)}/branch-sources/${encodeURIComponent(chatId)}`;
      // Refuses a session that can't be shared before Cloud hears of it.
      const status = await chatShare.status(port, localId, chatId);
      if (status.state === 'blocked') throw new Error('Fork this conversation to share it.');
      if (status.state === 'live') throw new Error('Already shared. Reopen Share to change access.');
      await chatShare.title(port, localId, chatId);
      check();
      const share = await create(audience, requestId);
      published.set(chatId, share.id);
      try {
        check();
        const path = `/v1/projects/${encodeURIComponent(project)}/shares/${encodeURIComponent(share.id)}/source`;
        const { ticket } = await cloudRequester(account.transport)<{ ticket: string }>(path, 'POST', {});
        check();
        await publishLatest(url, ticket, share.sourceId);
      } catch (error) {
        await end(share);
        throw new ShareRolledBack(formatShareError(error, 'Couldn’t share this session.'));
      }
      await reload();
    },
    async change({ id, revision }, audience) {
      await api.update(id, { revision, ...audience });
      await reload();
    },
    async stop(share) {
      await end(share);
      await reload();
    },
    async latest({ id }) {
      return (await refreshShares(scope)).find((share) => share.id === id) ?? null;
    },
  };
}
