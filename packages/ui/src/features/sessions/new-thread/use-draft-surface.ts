import { useAuiState } from '@assistant-ui/react';
import { useProjects } from '../use-projects';
import { useDraftConfigStore } from '../runtime/draft-config';
import { elsewhere, useWorkerSessions } from '../runtime/worker-sessions';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { IDLE_INITIALIZATION, useNewThreadReady } from '../runtime/new-thread-ready-store';
import { useIsNewThreadSwitchPending } from './new-thread-switch-pending';

export function useDraftSurface(mainThreadId: string | null | undefined) {
  const itemStatus = useAuiState((s) => s.threadListItem?.status);
  const messageCount = useAuiState((s) => s.thread.messages.length);
  const draftCfg = useDraftConfigStore((s) => (mainThreadId ? s.drafts.get(mainThreadId) : undefined));
  const { projects, listed } = useProjects();
  const projectsElsewhere = useWorkerSessions((s) => elsewhere(s, getActiveDaemon().id, 'projects'));
  const switchPending = useIsNewThreadSwitchPending();
  const initialization = useNewThreadReady((s) =>
    mainThreadId ? s.getInitialization(mainThreadId) : IDLE_INITIALIZATION,
  );

  const isNewLocal =
    mainThreadId != null && mainThreadId.startsWith('__LOCALID_') && itemStatus === 'new' && messageCount === 0;

  const isInitializing = switchPending || initialization.status === 'initializing';
  const initializationFailed = initialization.status === 'error';
  const waiting = isNewLocal && (isInitializing || initializationFailed);
  const firstRun =
    isNewLocal &&
    listed &&
    projects.length === 0 &&
    !projectsElsewhere &&
    draftCfg?.projectId == null &&
    !isInitializing &&
    !initializationFailed;
  return { firstRun, waiting, initialization, isNewLocal };
}
