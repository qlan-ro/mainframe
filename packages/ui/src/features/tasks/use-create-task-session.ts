import type { TaskKey } from '@qlan-ro/mainframe-types';
import { useAdapters } from '@/store/adapters';
import { useSettingsStore } from '@/store/settings';
import { showProject } from '@/store/sidebar-prefs';
import { watchOwner, requireOwner } from '../chat/outbox/scope';
import { initializeDraft } from '../sessions/new-thread/initialize-draft';
import { clearDraftConfig, patchDraftConfig } from '../sessions/runtime/draft-config';
import { createForLocal, isCreateInFlight } from '../sessions/runtime/new-thread-coordinator';
import { useNewThreadReady } from '../sessions/runtime/new-thread-ready-store';

/**
 * Creates the chat of a shared task apart from the new session on screen, which may hold an unfinished message.
 * The same `requestId` goes on with the chat an earlier try made.
 */
export function useCreateTaskSession(port: number) {
  const defaultAdapterId = useSettingsStore((s) => s.general.defaultAdapterId);
  const adapters = useAdapters();
  return async (taskKey: TaskKey, projectId: string, requestId: string): Promise<string> => {
    const current = watchOwner();
    const localId = `__LOCALID_task_${requestId}`;
    try {
      if (!isCreateInFlight(localId)) {
        showProject(projectId);
        await initializeDraft({ localId, projectId, port, defaultAdapterId, adapters, current });
        requireOwner(current);
        patchDraftConfig(localId, { taskKey, requestId });
      }
      return (await createForLocal(localId, port)).remoteId;
    } finally {
      clearDraftConfig(localId);
      useNewThreadReady.getState().clearReady(localId);
    }
  };
}
