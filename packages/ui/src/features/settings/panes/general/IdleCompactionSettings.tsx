import { useRef, useState } from 'react';
import { useSettingsStore } from '@/store/settings';
import { sameWorkerCheck } from '@/lib/daemon/active-daemon';
import { updateGeneralSettings } from '@/lib/api/settings';
import { saveErrorMessage } from '../shared/SaveError';
import { ToggleRow } from '../shared/ToggleRow';

export function IdleCompactionSettings({ port }: { port: number }) {
  const enabled = useSettingsStore((s) => s.general.idleCompaction.enabled);
  const [pending, setPending] = useState<boolean | null>(null);
  const saving = useRef(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  async function save(enabled: boolean) {
    if (saving.current) return;
    saving.current = true;
    setPending(enabled);
    setSaveError(null);
    const sameWorker = sameWorkerCheck();
    try {
      await updateGeneralSettings(port, { idleCompaction: { enabled } });
      if (sameWorker()) useSettingsStore.getState().patchGeneral({ idleCompaction: { enabled } });
    } catch (error: unknown) {
      setSaveError(saveErrorMessage(error));
    } finally {
      saving.current = false;
      setPending(null);
    }
  }

  return (
    <ToggleRow
      label="Compact idle chats"
      description="Summarize long idle chats before the provider's prompt cache expires, so returning is cheaper."
      checked={pending ?? enabled}
      disabled={pending !== null}
      error={saveError}
      onChange={(value) => void save(value)}
      testId="idle-compaction-enabled"
    />
  );
}
