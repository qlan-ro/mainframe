import { useSyncExternalStore } from 'react';
import { daemonClient } from '../lib/daemon-client';

function subscribe(callback: () => void): () => void {
  const unsub = daemonClient.onConnectionChange(() => callback());
  // Call immediately to sync initial state (handles hot reload race condition)
  // Use setTimeout to avoid calling during render
  setTimeout(callback, 0);
  return unsub;
}

function getSnapshot(): boolean {
  return daemonClient.connected;
}

export function useConnectionState(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot);
}
