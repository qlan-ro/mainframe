import { CloudError, type CloudTransport } from '@qlan-ro/mainframe-client-core/api/cloud';
import { createCloudSharesApi, type CloudShare } from '@qlan-ro/mainframe-client-core/api/cloud-shares';
import { apiBase, request } from '@/lib/api/http';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';

export function sharing(transport: CloudTransport, project: string, localId: string, port: number) {
  const api = createCloudSharesApi(transport, project);
  const worker = getActiveDaemon().id;
  const sources = new Map<string, string>();
  function remember<T extends CloudShare>(share: T) {
    sources.set(share.id, share.sourceId);
    return share;
  }
  async function stopWorker(id: string) {
    const source = sources.get(id);
    if (!source || getActiveDaemon().id !== worker) return false;
    const url = `${apiBase(port)}/api/projects/${encodeURIComponent(localId)}/shared-views/${encodeURIComponent(source)}`;
    return request<boolean>('DELETE', url);
  }
  return {
    ...api,
    list: async () => (await api.list()).map(remember),
    get: async (id: string) => remember(await api.get(id)),
    async revoke(id: string) {
      const stopped = stopWorker(id).catch(() => false);
      try {
        return await api.revoke(id);
      } catch (error) {
        if (error instanceof CloudError && error.code === 'share_not_found' && (await stopped)) return null;
        throw error;
      }
    },
  };
}
