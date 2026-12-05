/**
 * Provider quota REST wrapper. The merged blob is account-wide (no chat scope);
 * an `okEmpty` reply (no known quota yet) surfaces here as `null`.
 */
import type { ProviderQuota } from '@qlan-ro/mainframe-types';
import type { createHttpClient } from './http';

export function createQuotaApi(http: Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request'>) {
  /** GET the persisted quota blob for a provider; `null` when none is known (okEmpty). */
  const getQuota = (id: string, port?: number): Promise<ProviderQuota | null> =>
    http
      .request<ProviderQuota | undefined>('GET', `${http.apiBase(port)}/api/providers/${id}/quota`)
      .then((q) => q ?? null);

  /** Force a fresh pull; `null` when the provider still has nothing to report. */
  const refreshQuota = (id: string, port?: number): Promise<ProviderQuota | null> =>
    http
      .request<ProviderQuota | undefined>('POST', `${http.apiBase(port)}/api/providers/${id}/quota/refresh`)
      .then((q) => q ?? null);

  return { getQuota, refreshQuota };
}
