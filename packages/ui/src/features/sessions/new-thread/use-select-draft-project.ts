/**
 * useSelectDraftProject — (re)scope the CURRENT draft to a project, from the
 * welcome screen's picker.
 *
 * Deliberately NOT the full openNewThreadDraft sequence: the draft is already
 * the active thread, so there is no switch and — crucially — no return-target
 * write (the full sequence would point "cancel" back at the draft itself,
 * losing the route to the previous session). Just the seeding half: reset the
 * slot's config, initialize for the picked project, and show that project in
 * the sidebar the way the full sequence does. `moveDraft` says what stays.
 *
 * `temporary` survives the reset+reinitialize: it is captured before the reset
 * and passed into `initializeDraft`'s attempt-guarded write, so a superseded
 * call writes nothing instead of patching a later draft (todo #346).
 */
import { useAui } from '@assistant-ui/react';
import { mfToast } from '@/lib/toast';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { showProject } from '@/store/sidebar-prefs';
import { useSettingsStore } from '@/store/settings';
import { useAdapters } from '@/store/adapters';
import { getDraftConfig } from '../runtime/draft-config';
import { chooseUnplaced } from './unplaced-draft';
import { initializeDraft } from './initialize-draft';
import { moveDraft } from './move-draft';
import { rescopeNewThreadDraft } from './reset-new-thread-draft';

export function useSelectDraftProject(): (projectId: string | null) => Promise<void> {
  const aui = useAui();
  const port = useDaemonPort();
  const defaultAdapterId = useSettingsStore((s) => s.general.defaultAdapterId);
  const adapters = useAdapters();

  return async (projectId: string | null) => {
    const threads = aui.threads.getState();
    const localId = threads.newThreadId ?? threads.mainThreadId;
    if (localId == null) return;
    const before = getDraftConfig(localId);
    if (before?.projectId === projectId) return;
    if (before && adapters.some((adapter) => adapter.id === before.adapterId)) {
      const { adapterId, picks } = before;
      chooseUnplaced(localId, {
        adapterId,
        ...picks?.providers?.[adapterId],
        ...(picks?.permissionMode && { permissionMode: picks.permissionMode }),
        picks,
      });
    }
    const wasTemporary = before?.temporary === true;
    if (projectId != null) showProject(projectId);
    moveDraft(localId, before, { projectId }, () => rescopeNewThreadDraft(threads.newThreadId));
    try {
      await initializeDraft({
        localId,
        projectId,
        port,
        defaultAdapterId,
        adapters,
        ...(wasTemporary ? { temporary: true } : {}),
      });
    } catch (error) {
      mfToast.error('Couldn’t initialize session', {
        description: error instanceof Error ? error.message : String(error),
      });
    }
  };
}
