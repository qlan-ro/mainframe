import { useSyncExternalStore } from 'react';
import { subscribeActiveDaemon } from '@/lib/daemon/active-daemon';
import { subscribeRemotes } from '@/features/daemon/use-daemon-registry';
import { subscribeKnownWorkspaces } from '@/features/project-workers/known-workspaces';
import { workerLabel } from './worker-client';

function subscribeLabels(listener: () => void) {
  const active = subscribeActiveDaemon(listener);
  const remotes = subscribeRemotes(listener);
  const known = subscribeKnownWorkspaces(listener);
  return () => {
    active();
    remotes();
    known();
  };
}

export function useWorkerLabel(workerId: string) {
  return useSyncExternalStore(subscribeLabels, () => workerLabel(workerId));
}
