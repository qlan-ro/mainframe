/**
 * Adapter registry REST wrapper — the model capability catalog the composer
 * config toolbar reads (each adapter's models + supportedEfforts + supports*).
 */
import type { AdapterInfo } from '@qlan-ro/mainframe-types';
import type { createHttpClient } from './http';
import type { CreateQuery } from './http-port';

export function createAdaptersApi(
  http: Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request'>,
  createQuery: CreateQuery,
) {
  const getAdapters = (port: number): Promise<AdapterInfo[]> =>
    http.request<AdapterInfo[]>('GET', `${http.apiBase(port)}/api/adapters`);

  function getEffectiveModel(port: number, adapterId: string, projectId?: string, chatId?: string) {
    const query = createQuery();
    if (projectId) query.set('projectId', projectId);
    if (chatId) query.set('chatId', chatId);
    return http.request<string | null>(
      'GET',
      `${http.apiBase(port)}/api/adapters/${encodeURIComponent(adapterId)}/effective-model?${query}`,
    );
  }

  return { getAdapters, getEffectiveModel };
}
