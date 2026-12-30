import { useAui } from '@assistant-ui/react';
import { getDraftConfig } from '../runtime/draft-config';
import { takeTurn } from '../navigation-turn';
import { useNewThreadReady } from '../runtime/new-thread-ready-store';
import { UNPICKED_PROJECT, useNewThreadSwitchPending } from './new-thread-switch-pending';
import { useOpenNewThreadDraft } from './use-open-new-thread-draft';

export function useStartNewSession(): () => void {
  const { threads } = useAui();
  const openNewThreadDraft = useOpenNewThreadDraft();

  return () => {
    takeTurn();
    const { targetProjectId } = useNewThreadSwitchPending.getState();
    if (targetProjectId === UNPICKED_PROJECT) return;
    const { mainThreadId, newThreadId } = threads.getState();
    if (
      targetProjectId === undefined &&
      newThreadId != null &&
      mainThreadId === newThreadId &&
      getDraftConfig(newThreadId) === undefined &&
      useNewThreadReady.getState().getInitialization(newThreadId).status === 'idle'
    ) {
      return;
    }

    void openNewThreadDraft({}).catch(() => undefined);
  };
}

export function useStartProjectSession(): (projectId: string) => void {
  const { threads } = useAui();
  const openNewThreadDraft = useOpenNewThreadDraft();

  return (projectId: string) => {
    takeTurn();
    const { targetProjectId } = useNewThreadSwitchPending.getState();
    if (targetProjectId === projectId) return;
    const { mainThreadId, newThreadId } = threads.getState();
    if (targetProjectId === undefined && newThreadId != null && mainThreadId === newThreadId) {
      const initialization = useNewThreadReady.getState().getInitialization(newThreadId);
      if (initialization.status === 'initializing' && initialization.projectId === projectId) {
        return;
      }
    }

    void openNewThreadDraft({ projectId }).catch(() => undefined);
  };
}
