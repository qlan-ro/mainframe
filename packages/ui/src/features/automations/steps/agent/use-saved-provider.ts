/**
 * The defaults saved for a step's provider, which the daemon gives a run whose step names no
 * mode or model. Undefined means unknown (loading, or the load failed), never "nothing saved":
 * the daemon lists every provider it has. The composer's `useProviderDefaults` cannot serve
 * here, because it reads its port from an open chat.
 */
import { useEffect } from 'react';
import type { ProviderConfig } from '@qlan-ro/mainframe-types';
import { getProviderSettings } from '@/lib/api/settings';
import { useSettingsStore } from '@/store/settings';

/** `getProviderSettings` ignores its port: the active daemon target resolves on its own. */
const IGNORED_PORT = 0;

export function useSavedProvider(adapterId: string | undefined): ProviderConfig | undefined {
  const saved = useSettingsStore((s) => (adapterId ? s.providers[adapterId] : undefined));
  const missing = adapterId !== undefined && saved === undefined;

  useEffect(() => {
    if (!missing) return;
    let cancelled = false;
    getProviderSettings(IGNORED_PORT)
      .then((providers) => {
        if (!cancelled) useSettingsStore.getState().loadProviders(providers);
      })
      .catch((err: unknown) => console.warn('[automations/useSavedProvider] failed to load provider settings', err));
    return () => {
      cancelled = true;
    };
  }, [missing]);

  return saved;
}
