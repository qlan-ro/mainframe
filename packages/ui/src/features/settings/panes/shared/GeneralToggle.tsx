import { useRef, useState } from 'react';
import type { GeneralConfigPatch } from '@qlan-ro/mainframe-types';
import { useSettingsStore } from '@/store/settings';
import { updateGeneralSettings } from '@/lib/api/settings';
import { ToggleRow } from './ToggleRow';

interface GeneralToggleProps {
  port: number;
  label: string;
  description: string;
  checked: boolean;
  patch: (checked: boolean) => GeneralConfigPatch;
  testId: string;
}

/** A switch the daemon keeps: it shows the choice while it saves, and why when it could not. */
export function GeneralToggle({ port, checked, patch, ...row }: GeneralToggleProps) {
  const [pending, setPending] = useState<boolean | null>(null);
  const saving = useRef(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  async function save(next: boolean) {
    if (saving.current) return;
    saving.current = true;
    setPending(next);
    setSaveError(null);
    try {
      await updateGeneralSettings(port, patch(next));
      useSettingsStore.getState().patchGeneral(patch(next));
    } catch (error: unknown) {
      setSaveError(error instanceof Error ? error.message : 'Save failed');
    } finally {
      saving.current = false;
      setPending(null);
    }
  }

  return (
    <div className="flex flex-col">
      <ToggleRow
        {...row}
        checked={pending ?? checked}
        disabled={pending !== null}
        onChange={(value) => void save(value)}
      />
      {saveError !== null && (
        <p role="alert" className="text-xs text-fail">
          {saveError}
        </p>
      )}
    </div>
  );
}
