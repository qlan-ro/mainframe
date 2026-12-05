import { useAui } from '@assistant-ui/react';
import { useNewThreadReady } from '../runtime/new-thread-ready-store';
import { useNewThreadSwitchPending } from './new-thread-switch-pending';
import { useOpenNewThreadDraft } from './use-open-new-thread-draft';

export function useStartNewSession(): () => void {
  const { threads } = useAui();
  const openNewThreadDraft = useOpenNewThreadDraft();

  return () => {
    const { targetProjectId } = useNewThreadSwitchPending.getState();
    if (targetProjectId === null) return;
    const { mainThreadId, newThreadId } = threads.getState();
    if (targetProjectId === undefined && newThreadId != null && mainThreadId === newThreadId) {
      const initialization = useNewThreadReady.getState().getInitialization(newThreadId);
      if (initialization.status === 'initializing' && initialization.projectId === null) {
        return;
      }
    }

    void openNewThreadDraft({ projectId: null }).catch(() => undefined);
  };
}
