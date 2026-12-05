import { useAui } from '@assistant-ui/react';
import { useNewThreadReady } from '../runtime/new-thread-ready-store';
import { isNewThreadSwitchPending } from './new-thread-switch-pending';
import { useOpenNewThreadDraft } from './use-open-new-thread-draft';

export function useStartNewSession(): () => void {
  const { threads } = useAui();
  const openNewThreadDraft = useOpenNewThreadDraft();

  return () => {
    if (isNewThreadSwitchPending()) return;
    const { mainThreadId, newThreadId } = threads.getState();
    if (newThreadId != null && mainThreadId === newThreadId) {
      const initialization = useNewThreadReady.getState().getInitialization(newThreadId);
      if (initialization.status === 'initializing' && initialization.projectId === null) {
        return;
      }
    }

    void openNewThreadDraft({ projectId: null }).catch(() => undefined);
  };
}
