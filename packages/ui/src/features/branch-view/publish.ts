import { createCloudWorkersApi } from '@qlan-ro/mainframe-client-core/api/cloud-workers';
import { createCloudSharesApi } from '@qlan-ro/mainframe-client-core/api/cloud-shares';
import { cloudRequester } from '@qlan-ro/mainframe-client-core/api/cloud';
import { apiBase, request } from '@/lib/api/http';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import type { Account } from '../cloud/account';
import { projectAccess } from '../cloud/workspace';
import { isWorkspace, liveWorkspace } from '../project-workers/workspace-access';
import { ShareRolledBack, type SharedSessionPort } from '../shared-sessions';
import type { Frame } from './frames';

function endpoint(port: number, localId: string, chatId: string) {
  return `${apiBase(port)}/api/projects/${encodeURIComponent(localId)}/branch-sources/${encodeURIComponent(chatId)}`;
}

export function publisher(
  account: Account,
  localId: string,
  member: string,
  port: number,
): Pick<SharedSessionPort, 'preview' | 'share'> {
  const worker = getActiveDaemon().id;
  function scope() {
    const access = projectAccess(localId);
    if (access?.account !== account || access.project.membershipId !== member || getActiveDaemon().id !== worker)
      throw new Error('Project access changed. Reopen this session.');
    return access.project.id;
  }
  return {
    preview(chatId) {
      scope();
      return request<Frame>('GET', endpoint(port, localId, chatId));
    },
    async share(chatId, revision, audience, requestId) {
      const project = scope();
      const api = createCloudSharesApi(account.transport, project);
      const source = liveWorkspace(worker);
      if (isWorkspace(worker) && source?.projectId !== project)
        throw new Error('This workspace belongs to a different project.');
      const input = { ...audience, sourceId: 'branch_' + requestId, requestId };
      const result = source
        ? await createCloudWorkersApi(account.transport, project).createShare(source.id, input)
        : await api.create(input);
      try {
        scope();
        const path = `/v1/projects/${encodeURIComponent(project)}/shares/${encodeURIComponent(result.id)}/source`;
        const { ticket } = await cloudRequester(account.transport)<{ ticket: string }>(path, 'POST', {});
        scope();
        await request<null>('POST', endpoint(port, localId, chatId), { ticket, sourceId: result.sourceId, revision });
        return result;
      } catch (error) {
        await api.revoke(result.id);
        throw new ShareRolledBack(error instanceof Error ? error.message : 'Couldn’t share this session.', {
          cause: error,
        });
      }
    },
  };
}
