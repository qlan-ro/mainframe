import { useState } from 'react';
import { sameWorkerCheck } from '@/lib/daemon/active-daemon';
import { updateGeneralSettings } from '@/lib/api/settings';
import { useAdapters } from '@/store/adapters';
import { useSettingsStore } from '@/store/settings';
import { PickerRow } from '../shared/PickerRow';
import { saveErrorMessage } from '../shared/SaveError';

const AUTO = 'auto';

/** Which adapter seeds a new chat. `null` (the "Auto" option) auto-picks the first installed adapter. */
export function DefaultProvider({ port }: { port: number }) {
  const defaultAdapterId = useSettingsStore((s) => s.general.defaultAdapterId);
  const patchGeneral = useSettingsStore((s) => s.patchGeneral);
  // The saved default stays listed while its CLI is missing, or the control would show nothing.
  const choices = useAdapters().filter((a) => a.installed || a.id === defaultAdapterId);
  const [saveError, setSaveError] = useState<string | null>(null);

  function handleChange(v: string) {
    const value = v === AUTO ? null : v;
    setSaveError(null);
    const sameWorker = sameWorkerCheck();
    updateGeneralSettings(port, { defaultAdapterId: value })
      .then(() => {
        if (sameWorker()) patchGeneral({ defaultAdapterId: value });
      })
      .catch((err: unknown) => {
        console.warn('[settings/DefaultProvider]', err);
        setSaveError(saveErrorMessage(err));
      });
  }

  if (choices.length < 2) return null;
  return (
    <PickerRow
      label="Provider"
      error={saveError}
      prefix="settings-default-provider"
      current={defaultAdapterId ?? AUTO}
      options={[
        { id: AUTO, label: 'Auto (first installed)' },
        ...choices.map((adapter) => ({ id: adapter.id, label: adapter.name })),
      ]}
      onSelect={handleChange}
    />
  );
}
