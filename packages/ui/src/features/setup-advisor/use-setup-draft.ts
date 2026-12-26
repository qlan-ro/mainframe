import { useAui } from '@assistant-ui/react';
import { hasStash } from '@/features/chat/runtime/draft-stash';
import { draftHasContent } from '@/features/sessions/new-thread/draft-has-content';
import { useOpenNewThreadDraft } from '@/features/sessions/new-thread/use-open-new-thread-draft';
import { mfToast } from '@/lib/toast';
import { useUiPrefs } from '@/store/ui-prefs';

export function useSetupDraft() {
  const { threads } = useAui();
  const open = useOpenNewThreadDraft();
  return (projectId: string, prefill: string) => {
    const id = threads.getState().newThreadId;
    if (id && (hasStash(id) || draftHasContent(threads, id))) {
      mfToast.error('Finish or discard your unsent draft before starting setup.');
      return;
    }
    useUiPrefs.getState().setSidebarView('chats');
    void open({ projectId, adapterId: 'claude', prefill });
  };
}
