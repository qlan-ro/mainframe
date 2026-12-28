import { useCallback, useRef, useState } from 'react';
import type { ProviderConfig, ProviderConfigUpdate } from '@qlan-ro/mainframe-types';
import { useSettingsStore } from '@/store/settings';
import { sameWorkerCheck } from '@/lib/daemon/active-daemon';
import { updateProviderSettings } from '@/lib/api/settings';
import { saveErrorMessage } from '../shared/SaveError';

type Field = keyof ProviderConfigUpdate;
export type ProviderSaveErrors = Partial<Record<Field, string>>;

const EMPTY_CONFIG: ProviderConfig = {};

/** A field with saves in flight. */
interface PendingField {
  /** The last value the daemon is known to hold. */
  saved: unknown;
  inFlight: number;
  /** Number of the newest save. */
  newest: number;
  /** Why the newest save failed; null while it is open or once it succeeded. */
  failure: string | null;
}

/** Reads live state from the store, not a render's snapshot, so rapid changes compose.
 *  `''` tells the daemon to drop the key, so the store drops it too. */
function patchStore(adapterId: string, patch: Partial<Record<Field, unknown>>): void {
  const { providers, setProviderConfig } = useSettingsStore.getState();
  const next: Record<string, unknown> = { ...providers[adapterId] };
  for (const [field, value] of Object.entries(patch)) {
    if (value === '' || value === undefined) delete next[field];
    else next[field] = value;
  }
  setProviderConfig(adapterId, next as ProviderConfig);
}

/** One provider's settings. A change shows at once. When the newest change to a field is
 *  refused, the field goes back to the last value the daemon took. */
export function useProviderConfig(port: number, adapterId: string) {
  const config = useSettingsStore((s) => s.providers[adapterId] ?? EMPTY_CONFIG);
  const [errors, setErrors] = useState<ProviderSaveErrors>({});
  const pending = useRef(new Map<Field, PendingField>());

  const saveField = useCallback(
    async (field: Field, value: ProviderConfigUpdate[Field]) => {
      const stored = useSettingsStore.getState().providers[adapterId]?.[field];
      const entry = pending.current.get(field) ?? { saved: stored, inFlight: 0, newest: 0, failure: null };
      const id = ++entry.newest;
      entry.inFlight += 1;
      entry.failure = null;
      pending.current.set(field, entry);
      setErrors((current) => ({ ...current, [field]: undefined }));
      patchStore(adapterId, { [field]: value });
      const sameWorker = sameWorkerCheck();
      try {
        await updateProviderSettings(port, adapterId, { [field]: value });
        entry.saved = value;
      } catch (error: unknown) {
        console.warn('[settings/use-provider-config]', error);
        if (entry.newest === id) entry.failure = saveErrorMessage(error);
      }
      entry.inFlight -= 1;
      if (entry.inFlight > 0) return;
      pending.current.delete(field);
      if (entry.failure === null || !sameWorker()) return;
      patchStore(adapterId, { [field]: entry.saved });
      setErrors((current) => ({ ...current, [field]: entry.failure ?? undefined }));
    },
    [port, adapterId],
  );

  const update = useCallback(
    (patch: ProviderConfigUpdate) => {
      for (const field of Object.keys(patch) as Field[]) void saveField(field, patch[field]);
    },
    [saveField],
  );

  return { config, errors, update };
}
