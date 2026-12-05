import { create } from 'zustand';
import type { ProviderQuota } from '@qlan-ro/mainframe-types';

interface QuotaState {
  /** Account-wide plan quota keyed by adapter id. */
  byId: Record<string, ProviderQuota>;
}

export const useQuotaStore = create<QuotaState>(() => ({ byId: {} }));

/**
 * Store a provider's quota blob unless the held one is strictly fresher — a late REST read
 * must not clobber a newer push. A blob is the provider's whole window set, so replacing it
 * is also what drops a window the provider stopped reporting (Codex after a plan change).
 * An equal `observedAt` still applies: the daemon re-emits it to re-evaluate staleness.
 */
export function applyProviderQuota(adapterId: string, quota: ProviderQuota): void {
  useQuotaStore.setState((s) => {
    const current = s.byId[adapterId];
    if (current && current.observedAt > quota.observedAt) return s;
    return { byId: { ...s.byId, [adapterId]: quota } };
  });
}

export function resetQuota(): void {
  useQuotaStore.setState({ byId: {} });
}
