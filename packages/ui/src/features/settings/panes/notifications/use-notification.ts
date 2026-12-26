import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useState } from 'react';
import { useSettingsStore } from '@/store/settings';
import { updateGeneralSettings } from '@/lib/api/settings';
import type { NotificationConfig } from '@qlan-ro/mainframe-types';
import { saveErrorMessage } from '../shared/SaveError';

export function useNotification<G extends keyof NotificationConfig>(
  port: number,
  group: G,
  key: keyof NotificationConfig[G],
) {
  const checked = useSettingsStore((s) => s.general.notifications[group][key] === true);
  const [disabled, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function onChange(value: boolean) {
    if (disabled) return;
    const workerId = getActiveDaemon().id;
    const patch = useSettingsStore.getState().patchGeneral;
    const update = (next: boolean) => patch({ notifications: { [group]: { [key]: next } } });
    setBusy(true);
    setError(null);
    update(value);
    try {
      await updateGeneralSettings(port, { notifications: { [group]: { [key]: value } } });
    } catch (reason) {
      if (workerId !== getActiveDaemon().id) return;
      update(checked);
      setError(saveErrorMessage(reason));
    } finally {
      setBusy(false);
    }
  }
  return { checked, error, disabled, onChange };
}
