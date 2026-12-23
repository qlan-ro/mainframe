import { applyAdapterModelsEvent } from '@qlan-ro/mainframe-client-core/side-band/adapter-models';
/**
 * store/adapters.ts — the shared adapter catalog. Seeded from GET /api/adapters and kept
 * fresh by `adapter.models.updated`, applied only-if-newer by `modelsRevision`. Reset on
 * daemon switch/reconnect (module-level store survives the AppShell remount).
 */
import { useMemo } from 'react';
import { create } from 'zustand';
import type { AdapterInfo, AdapterModel } from '@qlan-ro/mainframe-types';
import { daemonWs } from '@/lib/daemon/ws-client';

interface AdaptersState {
  byId: Record<string, AdapterInfo>;
}

export const useAdaptersStore = create<AdaptersState>(() => ({ byId: {} }));

const EMPTY: readonly AdapterInfo[] = [];
/** Memoized: callers pass this array as a `useEffect` dep, and a fresh
 *  `Object.values()` each render re-armed those effects until React threw #185. */
export function useAdapters(): AdapterInfo[] {
  const byId = useAdaptersStore((s) => s.byId);
  return useMemo(() => (Object.keys(byId).length ? Object.values(byId) : (EMPTY as AdapterInfo[])), [byId]);
}

function isNewer(current: number | undefined, incoming: number | undefined): boolean {
  if (incoming === undefined) return false;
  return current === undefined || incoming > current;
}

export function seedAdapters(list: AdapterInfo[]): void {
  useAdaptersStore.setState((s) => {
    const byId = { ...s.byId };
    for (const inc of list) {
      const cur = byId[inc.id];
      if (!cur) {
        byId[inc.id] = inc;
        continue;
      }
      const takeModels = isNewer(cur.modelsRevision, inc.modelsRevision);
      byId[inc.id] = {
        ...inc,
        models: takeModels ? inc.models : cur.models,
        modelsRevision: takeModels ? inc.modelsRevision : cur.modelsRevision,
        catalogSource: takeModels ? inc.catalogSource : cur.catalogSource,
      };
    }
    return { byId };
  });
}

/** `installed` is the probe's verdict, applied OUTSIDE the revision guard — that guard gates the
 *  model list only. The boot snapshot reads `installed:false` whenever the probe outruns the
 *  daemon's 2s list cap, and this event is the only correction before a reconnect.
 *
 *  `executableSource`, `capabilities` and `forkUnavailableReason` (todo #368) follow the same
 *  rule: a saved path or a version-gated capability can flip them with no catalog change, so
 *  they apply outside the models-revision guard too. Absent (older daemon, or no change this fire) leaves the
 *  adapter's current values alone. */
export function applyAdapterModels(
  adapterId: string,
  models: AdapterModel[],
  modelsRevision: number,
  installed?: boolean,
  capabilities?: AdapterInfo['capabilities'],
  forkUnavailableReason?: string,
  executableSource?: AdapterInfo['executableSource'],
): void {
  useAdaptersStore.setState((s) => {
    const cur = s.byId[adapterId];
    if (cur) {
      const next = applyAdapterModelsEvent(cur, {
        type: 'adapter.models.updated',
        adapterId,
        models,
        modelsRevision,
        installed,
        capabilities,
        forkUnavailableReason,
        executableSource,
      });
      return next === cur ? s : { byId: { ...s.byId, [adapterId]: next } };
    }
    // Placeholder identity that under-reports on purpose (every capability false,
    // id-as-name), so a capability-gated control hides rather than offers a mode the
    // real adapter may not support. It BRIEFLY lies until
    // the seed that follows reset-on-connect refreshes it via seedAdapters (blocker #11). The
    // ordering guarantee: seedAdaptersFor always fires getAdapters right after resetRevisionBaseline,
    // so the real snapshot overwrites identity within a few ms.
    const partial: AdapterInfo = {
      id: adapterId,
      name: adapterId,
      description: '',
      installed: installed ?? true,
      models,
      modelsRevision,
      catalogSource: 'probed',
      capabilities: capabilities ?? { planMode: false, autoMode: false },
      forkUnavailableReason,
      executableSource,
    };
    return { byId: { ...s.byId, [adapterId]: partial } };
  });
}

/** Drop the revision baseline (accept-anything) but KEEP models visible — used on reconnect/reseed
 *  so a restarted same-port daemon's tied-revision snapshot still applies without a blank flash. */
export function resetRevisionBaseline(): void {
  useAdaptersStore.setState((s) => {
    const byId: Record<string, AdapterInfo> = {};
    for (const [id, a] of Object.entries(s.byId)) byId[id] = { ...a, modelsRevision: undefined };
    return { byId };
  });
}

/** Hard clear — visible blank. Reserved for a genuine daemon SWITCH (disposeDaemonSession). */
export function resetAdapters(): void {
  useAdaptersStore.setState({ byId: {} });
}

/** Register the single always-on `adapter.models.updated` subscriber. Mount once at the app root. */
export function installAdapterModelsSubscriber(): () => void {
  return daemonWs.onEvent((event) => {
    if (event.type !== 'adapter.models.updated') return;
    applyAdapterModels(
      event.adapterId,
      event.models,
      event.modelsRevision,
      event.installed,
      event.capabilities,
      event.forkUnavailableReason,
      event.executableSource,
    );
  });
}
