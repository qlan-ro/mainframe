/** The desktop app's own update. The shell says each step once and can't be asked again, so the last one is kept here. */
import { create } from 'zustand';
import type { UpdateStatus } from '@qlan-ro/mainframe-types';
import { getHost } from '@/lib/host';

interface AppUpdate {
  status: UpdateStatus;
  /** What failed was the download, so trying again means downloading again. */
  downloadFailed?: boolean;
}
export const useAppUpdate = create<AppUpdate>(() => ({ status: { state: 'not-available' } }));

export async function downloadAppUpdate(): Promise<void> {
  if (useAppUpdate.getState().status.state === 'downloading') return;
  useAppUpdate.setState({ status: { state: 'downloading', percent: 0 }, downloadFailed: false });
  try {
    await getHost().updates.download();
  } catch (error) {
    console.warn('[store/app-update] download failed', error);
    if (useAppUpdate.getState().status.state !== 'downloading') return;
    const message = error instanceof Error ? error.message : String(error);
    useAppUpdate.setState({ status: { state: 'error', message }, downloadFailed: true });
  }
}

/** A check hides a missing connection, so after a failed download it would look as if there were no update. */
export function retryAppUpdate(): void {
  if (useAppUpdate.getState().downloadFailed) void downloadAppUpdate();
  else recheckAppUpdate();
}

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
    .updates.onStatus((status) => useAppUpdate.setState({ status, downloadFailed: false }))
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
