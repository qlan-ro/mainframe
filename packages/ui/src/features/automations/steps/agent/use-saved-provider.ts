/**
 * The defaults saved for a step's provider, which the daemon gives a run whose step names no
 * mode or model. `saved` undefined means unknown (loading, or the load failed), never "nothing
 * saved": the daemon lists every provider it has. The composer's `useProviderDefaults` cannot
 * serve here, because it reads its port from an open chat.
 */
import { useCallback, useEffect, useState } from 'react';
import type { ProviderConfig } from '@qlan-ro/mainframe-types';
import { getProviderSettings } from '@/lib/api/settings';
import { useSettingsStore } from '@/store/settings';

/** `getProviderSettings` ignores its port: the active daemon target resolves on its own. */
const IGNORED_PORT = 0;

export interface SavedProvider {
  saved: ProviderConfig | undefined;
  /** Reads unknown defaults once more; does nothing once they are known. */
  reload: () => void;
}

export function useSavedProvider(adapterId: string | undefined): SavedProvider {
  const saved = useSettingsStore((s) => (adapterId ? s.providers[adapterId] : undefined));
  const missing = adapterId !== undefined && saved === undefined;
  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);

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
  }, [missing, attempt]);

  return { saved, reload };
}
