import { useAui } from '@assistant-ui/react';
import { hasStash } from '@/features/chat/runtime/draft-stash';
import { draftHasContent } from '@/features/sessions/new-thread/draft-has-content';
import { useOpenNewThreadDraft } from '@/features/sessions/new-thread/use-open-new-thread-draft';
import { mfToast } from '@/lib/toast';
import { useAdapters } from '@/store/adapters';
import { useSettingsStore } from '@/store/settings';
import { useUiPrefs } from '@/store/ui-prefs';

export function useSetupDraft() {
  const { threads } = useAui();
  const preferred = useSettingsStore((s) => s.general.defaultAdapterId);
  const installed = useAdapters().filter((a) => a.installed);
  const adapter = installed.find((a) => a.id === preferred) ?? installed[0];
  const open = useOpenNewThreadDraft();
  return (projectId: string, prefill: string) => {
    if (!adapter) {
      mfToast.error('Install a provider in Settings before starting setup.');
      return;
    }
    const id = threads.getState().newThreadId;
    if (id && (hasStash(id) || draftHasContent(threads, id))) {
      mfToast.error('Finish or discard your unsent draft before starting setup.');
      return;
    }
    useUiPrefs.getState().setSidebarView('chats');
    void open({ projectId, adapterId: adapter.id, prefill });
  };
}
