import { workerInSentence } from '@/lib/daemon/local-target';
import { useState } from 'react';
import { useSwitchToWorker } from '@/features/daemon/use-switch-to-worker';
import { useActiveWorkerId, workerLabel } from '@/features/projects/placement/worker-client';
import { useWorkerChoices, WorkerPicker } from '@/features/projects/placement/WorkerSelect';
import { mfToast } from '@/lib/toast';
import { useSettingsStore } from '@/store/settings';

/** Says which worker the settings under it belong to, and switches to another. Nothing to say while there is only one. */
export function SettingsWorker() {
  const active = useActiveWorkerId();
  const paired = useWorkerChoices();
  const switchTo = useSwitchToWorker();
  const [next, setNext] = useState<string>();
  const choices = paired.some((c) => c.id === active)
    ? paired
    : [...paired, { id: active, label: workerLabel(active) }];
  if (choices.length < 2) return <h2>This Mac</h2>;

  async function choose(id: string) {
    const { selectedProvider, setSelectedProvider } = useSettingsStore.getState();
    setNext(id);
    try {
      await switchTo(id, undefined, { carry: 'written' });
      setSelectedProvider(selectedProvider);
    } catch (error) {
      mfToast.error(`Couldn’t connect to ${workerInSentence(workerLabel(id))}`, {
        description: error instanceof Error ? error.message : undefined,
      });
    }
    setNext(undefined);
  }

  return (
    <div className="flex items-center gap-2 [&_button]:min-w-0 [&_button]:flex-1">
      <h2>Worker</h2>
      <WorkerPicker
        label="Worker"

        testId="settings-worker"
        choices={choices}
        value={next ?? active}
        disabled={next !== undefined}
        onChange={(id) => id && id !== active && void choose(id)}
      />
    </div>
  );
}
