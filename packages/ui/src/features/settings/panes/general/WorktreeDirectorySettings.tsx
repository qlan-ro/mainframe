import { useState } from 'react';
import { useSettingsStore } from '@/store/settings';
import { sameWorkerCheck } from '@/lib/daemon/active-daemon';
import { updateGeneralSettings } from '@/lib/api/settings';
import { Input } from '@/components/ui/input';
import { Button, useSavedMoment } from '@/components/ui/button';
import { saveErrorMessage } from '../shared/SaveError';

function useWorktreeDirectory(port: number) {
  const general = useSettingsStore((s) => s.general);
  const patchGeneral = useSettingsStore((s) => s.patchGeneral);
  const [localDir, setLocalDir] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  const displayDir = localDir ?? general.worktreeDir;
  const isDirty = localDir !== null && localDir !== general.worktreeDir;

  function handleDirChange(e: React.ChangeEvent<HTMLInputElement>) {
    setLocalDir(e.target.value);
    setSaveError(null);
    setSaved(false);
  }

  function handleSave() {
    if (!isDirty || localDir === null || busy) return;
    const dir = localDir;
    const sameWorker = sameWorkerCheck();
    setBusy(true);
    setSaveError(null);
    updateGeneralSettings(port, { worktreeDir: dir })
      .then(() => {
        if (sameWorker()) patchGeneral({ worktreeDir: dir });
        setLocalDir(null);
        setSaved(true);
      })
      .catch((err: unknown) => {
        console.warn('[settings/GeneralPane]', err);
        setSaveError(saveErrorMessage(err));
      })
      .finally(() => setBusy(false));
  }

  return { displayDir, isDirty, busy, saved, saveError, handleDirChange, handleSave };
}

export function WorktreeDirectorySettings({ port }: { port: number }) {
  const { displayDir, isDirty, busy, saved, saveError, handleDirChange, handleSave } = useWorktreeDirectory(port);
  const savedNow = useSavedMoment(saved);
  return (
    <div className="flex flex-col gap-1.5 py-3">
      <h4 id="worktree-directory" className="text-sm font-medium">
        Worktree directory
      </h4>
      <div className="flex items-start gap-2">
        <div className="grid min-w-0 flex-1 gap-1.5">
          <Input
            type="text"
            aria-labelledby="worktree-directory"
            disabled={busy}
            help="Relative path where worktrees are created inside project folders."
            error={saveError ? `Not saved. ${saveError}` : undefined}
            data-testid="settings-worktree-dir-input"
            value={displayDir}
            onChange={handleDirChange}
          />
        </div>
        {(isDirty || savedNow) && (
          <Button size="sm" busy={busy} saved={saved} data-testid="settings-worktree-dir-save" onClick={handleSave}>
            {saveError ? 'Try again' : 'Save'}
          </Button>
        )}
      </div>
    </div>
  );
}
