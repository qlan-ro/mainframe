/** The active worker's always-mounted half: restores the last one, and notices a lost one. */
import { WorkerProjectDialog } from '@/features/projects/placement/WorkerProjectDialog';
import { useDaemonRegistry } from './use-daemon-registry';
import { useRestoreLastDaemon } from './use-restore-last-daemon';
import { useWorkerDisconnect } from './use-worker-disconnect';

export function WorkerHost() {
  const registry = useDaemonRegistry();
  useRestoreLastDaemon(registry);
  useWorkerDisconnect(registry);
  return <WorkerProjectDialog />;
}
