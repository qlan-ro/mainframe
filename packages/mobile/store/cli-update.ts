import { create } from 'zustand';
import type { ProviderCliStatus } from '@qlan-ro/mainframe-types';

interface CliUpdateStoreState {
  /** Latest CLI status keyed by adapter id; only providers the daemon can update appear. */
  byId: Record<string, ProviderCliStatus>;
}

export const useCliUpdateStore = create<CliUpdateStoreState>(() => ({ byId: {} }));

/** Replace one provider's status wholesale — REST replies and `provider.cli.updated` both carry it whole. */
export function applyProviderCliStatus(status: ProviderCliStatus): void {
  useCliUpdateStore.setState((s) => ({ byId: { ...s.byId, [status.adapterId]: status } }));
}

/**
 * Apply the `cli/update` reply unless a push for the same run already landed: the daemon
 * emits `provider.cli.updated` before it replies, so progress (or the finished state) can
 * arrive first and the "running" reply must not roll it back.
 */
export function applyProviderCliUpdateStarted(status: ProviderCliStatus): void {
  useCliUpdateStore.setState((s) => {
    const current = s.byId[status.adapterId]?.update?.startedAt;
    const started = status.update?.startedAt;
    if (current !== undefined && started !== undefined && current >= started) return s;
    return { byId: { ...s.byId, [status.adapterId]: status } };
  });
}

export function seedProviderCliStatuses(list: ProviderCliStatus[]): void {
  useCliUpdateStore.setState((s) => {
    const byId = { ...s.byId };
    for (const status of list) byId[status.adapterId] = status;
    return { byId };
  });
}

export function resetProviderCliStatuses(): void {
  useCliUpdateStore.setState({ byId: {} });
}
