/**
 * useOpenNewThreadDraft — binds openNewThreadDraft's dependencies to the real
 * aui client and stores.
 */
import { useAui } from '@assistant-ui/react';
import { openNewThreadDraft, type OpenNewThreadDraftArgs } from './open-new-thread-draft';
import { resetNewThreadDraft } from './reset-new-thread-draft';
import { initializeDraft } from './initialize-draft';
import { useDraftReturnTarget } from './use-draft-return-target';
import { showProject } from '@/store/sidebar-prefs';
import { useSettingsStore } from '@/store/settings';
import { useAdapters } from '@/store/adapters';
import { parkHiddenDraftTerminals } from '@/store/worker-terminals';
import { useDaemonPort } from '../runtime/daemon-port-context';
import { joinText } from '@/features/chat/composer/draft-content/draft-rest';
import { readLiveComposerState } from '@/features/chat/composer/read-live-composer-state';
import { mfToast } from '@/lib/toast';

export function useOpenNewThreadDraft(): (args: OpenNewThreadDraftArgs) => Promise<void> {
  const aui = useAui();
  const defaultAdapterId = useSettingsStore((s) => s.general.defaultAdapterId);
  const adapters = useAdapters();
  const port = useDaemonPort();

  return (args: OpenNewThreadDraftArgs) =>
    openNewThreadDraft(args, {
      showProject,
      runtimeThreads: aui.threads,
      setReturnTarget: (id) => useDraftReturnTarget.getState().setReturnTarget(id),
      resetNewThreadDraft: (id) => {
        if (id) parkHiddenDraftTerminals(id);
        resetNewThreadDraft(id);
      },
      initializeDraft: ({ localId, projectId, adapterId }) =>
        initializeDraft({ localId, projectId, port, defaultAdapterId, adapters, adapterId }),
      // The live main-thread composer, not `aui.composer` — that's rebound to a
      // message's edit composer inside a message (e.g. the instruction chip) and
      // is a scoped stand-in elsewhere. `threads.thread('main')` is a root scope
      // no provider shadows.
      // The slot can still hold what was typed in it before: a prefill goes under that.
      setText: (text) => {
        const composer = aui.threads.thread('main').composer();
        const typed = readLiveComposerState(composer).text;
        if (!typed.endsWith(text)) composer.setText(joinText(typed, text));
      },
      mfToastError: (title, options) => mfToast.error(title, options),
    });
}
