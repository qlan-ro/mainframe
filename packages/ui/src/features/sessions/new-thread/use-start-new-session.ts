import { useAui } from '@assistant-ui/react';
import { useNewThreadReady } from '../runtime/new-thread-ready-store';
import { isNewThreadSwitchPending } from './new-thread-switch-pending';
import { useOpenNewThreadDraft } from './use-open-new-thread-draft';

// Generic New starts unscoped. Ignore repeats that would restart the active draft's setup.
export function useStartNewSession(): () => void {
  const { threads } = useAui();
  const openNewThreadDraft = useOpenNewThreadDraft();

  return () => {
    if (isNewThreadSwitchPending()) return;
    const { mainThreadId, newThreadId } = threads.getState();
    if (
      newThreadId != null &&
      mainThreadId === newThreadId &&
      useNewThreadReady.getState().getInitialization(newThreadId).status === 'initializing'
    ) {
      return;
    }

    void openNewThreadDraft({ projectId: null }).catch(() => undefined);
  };
}
