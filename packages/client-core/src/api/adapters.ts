/**
 * Adapter registry REST wrapper — the model capability catalog the composer
 * config toolbar reads (each adapter's models + supportedEfforts + supports*).
 */
import type { AdapterInfo, CliDefaults } from '@qlan-ro/mainframe-types';
import type { createHttpClient } from './http';
import type { CreateQuery } from './http-port';
import { setScope, type GitScope } from './git-types';

export function createAdaptersApi(
  http: Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request'>,
  createQuery: CreateQuery,
) {
  const getAdapters = (port: number): Promise<AdapterInfo[]> =>
    http.request<AdapterInfo[]>('GET', `${http.apiBase(port)}/api/adapters`);

  function adapterUrl(port: number, adapterId: string, route: string, projectId?: string, scope?: string | GitScope) {
    const query = createQuery();
    if (projectId) query.set('projectId', projectId);
    setScope(query, scope);
    return `${http.apiBase(port)}/api/adapters/${encodeURIComponent(adapterId)}/${route}?${query}`;
  }

  const getEffectiveModel = (port: number, adapterId: string, projectId?: string, scope?: string | GitScope) =>
    http.request<string | null>('GET', adapterUrl(port, adapterId, 'effective-model', projectId, scope));

  /** Rejects when the CLI's configuration could not be read. */
  const getCliDefaults = (port: number, adapterId: string, projectId?: string, scope?: string | GitScope) =>
    http.request<CliDefaults>('GET', adapterUrl(port, adapterId, 'cli-defaults', projectId, scope));

  return { getAdapters, getEffectiveModel, getCliDefaults };
}
