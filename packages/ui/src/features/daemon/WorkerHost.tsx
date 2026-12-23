/** The active worker's always-mounted half: restores the last one, notices a lost one, and covers the app while it is out of reach. */
import type { DaemonMeta, DaemonTarget } from '@qlan-ro/mainframe-types';
import { ConnectionOverlay } from '@/app/ConnectionOverlay';
import { useConnectionStatus } from '@/app/ConnectionStatusContext';
import { WorkerProjectDialog } from '@/features/projects/placement/WorkerProjectDialog';
import { useActiveDaemon } from './active-daemon-context';
import { DaemonUnreachableBody } from './DaemonUnreachableBody';
import { parseRemoteUrl } from './pair-daemon';
import { useDaemonRegistry } from './use-daemon-registry';
import { useRestoreLastDaemon } from './use-restore-last-daemon';
import { useWorkerDisconnect } from './use-worker-disconnect';

/** The registry loads asynchronously; until it does, the target is all we have. */
function targetToMeta(target: DaemonTarget): DaemonMeta {
  return { id: target.id, kind: target.kind, label: target.label, host: parseRemoteUrl(target.baseUrl).host };
}

export function WorkerHost() {
  const registry = useDaemonRegistry();
  useRestoreLastDaemon(registry);
  useWorkerDisconnect(registry);
  const { target } = useActiveDaemon();
  const { state } = useConnectionStatus();
  const active = registry.daemons.find((d) => d.id === registry.activeId) ?? targetToMeta(target);
  return (
    <>
      <WorkerProjectDialog />
      {/* A lost local daemon is App's reconnect overlay. */}
      <ConnectionOverlay open={active.kind === 'remote' && state === 'disconnected'}>
        <DaemonUnreachableBody
          target={active}
          onSwitchLocal={() => void registry.switchTo('local', { carry: 'written' })}
        />
      </ConnectionOverlay>
    </>
  );
}
