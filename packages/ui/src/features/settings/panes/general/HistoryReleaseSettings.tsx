import { useRef, useState } from 'react';
import { HISTORY_RELEASE_MINUTE_OPTIONS } from '@qlan-ro/mainframe-types';
import { useSettingsStore } from '@/store/settings';
import { sameWorkerCheck } from '@/lib/daemon/active-daemon';
import { updateGeneralSettings } from '@/lib/api/settings';
import { PickerRow } from '../shared/PickerRow';
import { saveErrorMessage } from '../shared/SaveError';

const NEVER = 'never';

function minutesLabel(minutes: number): string {
  return minutes % 60 === 0 ? `${minutes / 60} hour${minutes === 60 ? '' : 's'}` : `${minutes} min`;
}

function optionId(idleMinutes: number | null): string {
  return idleMinutes === null ? NEVER : String(idleMinutes);
}

/** The offered idle times, plus a stored value the daemon accepts but the UI does not offer. */
function options(current: number | null): { id: string; label: string; description?: string }[] {
  const minutes: number[] = [...HISTORY_RELEASE_MINUTE_OPTIONS];
  if (current !== null && !minutes.includes(current)) {
    minutes.push(current);
    minutes.sort((a, b) => a - b);
  }
  return [
    ...minutes.map((m) => ({ id: String(m), label: `After ${minutesLabel(m)}` })),
    { id: NEVER, label: 'Never', description: 'Sessions you have opened stay in memory.' },
  ];
}

/** How long a chat nobody has open or uses keeps its history in the daemon's memory. */
export function HistoryReleaseSettings({ port }: { port: number }) {
  const idleMinutes = useSettingsStore((s) => s.general.historyRelease.idleMinutes);
  const [pending, setPending] = useState<number | null | undefined>(undefined);
  const saving = useRef(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const shown = pending === undefined ? idleMinutes : pending;

  async function save(next: number | null) {
    if (saving.current) return;
    saving.current = true;
    setPending(next);
    setSaveError(null);
    const sameWorker = sameWorkerCheck();
    try {
      await updateGeneralSettings(port, { historyRelease: { idleMinutes: next } });
      if (sameWorker()) useSettingsStore.getState().patchGeneral({ historyRelease: { idleMinutes: next } });
    } catch (error: unknown) {
      setSaveError(saveErrorMessage(error));
    } finally {
      saving.current = false;
      setPending(undefined);
    }
  }

  return (
    <PickerRow
      label="Free memory of idle sessions"
      description="After this long unused. Reloads when you return."
      options={options(idleMinutes)}
      current={optionId(shown)}
      prefix="history-release"
      disabled={pending !== undefined}
      error={saveError}
      onSelect={(value) => {
        if (value !== optionId(shown)) void save(value === NEVER ? null : Number(value));
      }}
    />
  );
}
