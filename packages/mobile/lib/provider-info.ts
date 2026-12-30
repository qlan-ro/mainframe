import { getProviderCliStatuses, getProviderQuota } from './api';
import { QUOTA_PROVIDERS } from '@qlan-ro/mainframe-client-core/side-band/quota';
import { applyProviderQuota, resetQuota } from '../store/quota';
import { resetFreshness } from './fresh-provider-info';
import { resetProviderCliStatuses, seedProviderCliStatuses } from '../store/cli-update';

/**
 * Read provider CLI versions and plan quota for the active server. Each read is quiet on
 * failure: a daemon without the route (404) or an offline blip leaves the store empty, and
 * the Settings groups / chat indicator stay hidden rather than showing an error.
 */
export function loadProviderInfo(): void {
  getProviderCliStatuses()
    .then(seedProviderCliStatuses)
    .catch((err) => console.warn('[provider-info] cli status unavailable:', err));

  for (const { id } of QUOTA_PROVIDERS) {
    getProviderQuota(id)
      .then((quota) => {
        if (quota) applyProviderQuota(id, quota);
      })
      .catch((err) => console.warn(`[provider-info] quota unavailable for ${id}:`, err));
  }
}

export function resetProviderInfo(): void {
  resetProviderCliStatuses();
  resetQuota();
  resetFreshness();
}
