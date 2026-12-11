/**
 * Adapter registry REST wrapper — the model capability catalog the composer
 * config toolbar reads (each adapter's models + supportedEfforts + supports*).
 */
import type { AdapterInfo, EffortLevel } from '@qlan-ro/mainframe-types';
import type { createHttpClient } from './http';
import type { CreateQuery } from './http-port';

export function createAdaptersApi(
  http: Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request'>,
  createQuery: CreateQuery,
) {
  const getAdapters = (port: number): Promise<AdapterInfo[]> =>
    http.request<AdapterInfo[]>('GET', `${http.apiBase(port)}/api/adapters`);

  function adapterUrl(port: number, adapterId: string, route: string, projectId?: string, chatId?: string) {
    const query = createQuery();
    if (projectId) query.set('projectId', projectId);
    if (chatId) query.set('chatId', chatId);
    return `${http.apiBase(port)}/api/adapters/${encodeURIComponent(adapterId)}/${route}?${query}`;
  }

  const getEffectiveModel = (port: number, adapterId: string, projectId?: string, chatId?: string) =>
    http.request<string | null>('GET', adapterUrl(port, adapterId, 'effective-model', projectId, chatId));

  /** The effort the CLI's own configuration sets; null when it sets none. Rejects when it could not be read. */
  const getConfiguredEffort = (port: number, adapterId: string, projectId?: string, chatId?: string) =>
    http.request<EffortLevel | null>('GET', adapterUrl(port, adapterId, 'configured-effort', projectId, chatId));

  return { getAdapters, getEffectiveModel, getConfiguredEffort };
}
