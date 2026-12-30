import { useEffect } from 'react';
import type { GeneralConfig } from '@qlan-ro/mainframe-types';
import { useIsConnected } from '@/app/ConnectionStatusContext';
import { useKnownDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { getGeneralSettings } from '@/lib/api/settings';
import { sameWorkerCheck } from '@/lib/daemon/active-daemon';
import { useSettingsStore } from '@/store/settings';

const AGAIN_MS = 5000;

/** Reads the active worker's general settings when it connects, for what needs them outside the Settings page. */
export function useLoadGeneral(): void {
  const port = useKnownDaemonPort();
  const connected = useIsConnected();
  useEffect(() => {
    if (!port || !connected) return;
    const sameWorker = sameWorkerCheck();
    const { loadGeneral, patchGeneral } = useSettingsStore.getState();
    let stopped = false;
    let again: ReturnType<typeof setTimeout> | undefined;
    const read = (take: (general: GeneralConfig) => void, onFailure?: () => void) =>
      getGeneralSettings(port).then(
        (general) => {
          if (!stopped && sameWorker()) take(general);
        },
        (error: unknown) => {
          console.warn('[settings] could not read the general settings', error);
          if (!stopped) onFailure?.();
        },
      );
    const load = () => void read(loadGeneral, () => (again = setTimeout(load, AGAIN_MS)));
    // A switch turned on the phone sends no event, and it counts from the moment another app is in front.
    const onBlur = () => void read(({ notifications }) => patchGeneral({ notifications }));
    load();
    window.addEventListener('blur', onBlur);
    return () => {
      stopped = true;
      clearTimeout(again);
      window.removeEventListener('blur', onBlur);
    };
  }, [port, connected]);
}
