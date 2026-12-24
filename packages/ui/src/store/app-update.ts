/** The desktop app's own update. The shell says each step once and can't be asked again, so the last one is kept here. */
import { create } from 'zustand';
import type { UpdateStatus } from '@qlan-ro/mainframe-types';
import { getHost } from '@/lib/host';

export const useAppUpdate = create<{ status: UpdateStatus }>(() => ({ status: { state: 'not-available' } }));

/** Checks again, for a changed channel. A download under way or waiting for its restart is left alone. */
export function recheckAppUpdate(): void {
  const { state } = useAppUpdate.getState().status;
  if (state === 'downloading' || state === 'downloaded') return;
  getHost()
    .updates.check()
    .catch((error: unknown) => console.warn('[store/app-update] check failed', error));
}

/** Mount once at the app root, above everything a switch of worker or a hidden sidebar unmounts. */
export function installAppUpdateSubscriber(): () => void {
  let stopped = false;
  let unsubscribe: (() => void) | undefined;
  getHost()
    .updates.onStatus((status) => useAppUpdate.setState({ status }))
    .then((off) => {
      if (stopped) off();
      else unsubscribe = off;
    })
    .catch((error: unknown) => console.warn('[store/app-update] subscribe failed', error));
  return () => {
    stopped = true;
    unsubscribe?.();
  };
}
