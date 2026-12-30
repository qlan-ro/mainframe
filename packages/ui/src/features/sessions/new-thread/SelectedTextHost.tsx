import { useAui } from '@assistant-ui/react';
import type { SelectedText } from '@qlan-ro/mainframe-types';
import { focusVisibleComposer } from '@/features/chat/composer/focus-composer';
import { useDraftContent } from '@/features/chat/composer/draft-content/draft-content-store';
import { useArrival } from '@/lib/host/use-arrival';
import { mfToast } from '@/lib/toast';
import { useUiPrefs } from '@/store/ui-prefs';
import { takeTurn } from '../navigation-turn';
import { useStartSettled } from '../ws/use-start-settled';
import { useOpenNewThreadDraft } from './use-open-new-thread-draft';

/** Text selected in another app opens a new session that quotes it. The person says what to do with it. */
export function SelectedTextHost() {
  const { threads } = useAui();
  const openNewThreadDraft = useOpenNewThreadDraft();
  const open = async ({ text, from, shortened }: SelectedText) => {
    const isCurrent = takeTurn();
    useUiPrefs.getState().setSidebarView('chats');
    await openNewThreadDraft({});
    const { newThreadId, mainThreadId } = threads.getState();
    if (!isCurrent() || !newThreadId || newThreadId !== mainThreadId) return;
    useDraftContent.getState().add(newThreadId, [{ kind: 'quote', quote: text, app: from ?? '', note: '' }], true);
    if (shortened)
      mfToast.warning('Only the start of the text was taken', { description: 'The selection was too long.' });
    requestAnimationFrame(focusVisibleComposer);
  };
  useArrival('text', (selected) => void open(selected), useStartSettled());
  return null;
}
