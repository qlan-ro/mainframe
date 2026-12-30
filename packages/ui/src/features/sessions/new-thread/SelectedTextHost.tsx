import { useEffect, useEffectEvent } from 'react';
import { useAui } from '@assistant-ui/react';
import { create } from 'zustand';
import type { SelectedText } from '@qlan-ro/mainframe-types';
import { focusVisibleComposer } from '@/features/chat/composer/focus-composer';
import { useDraftContent } from '@/features/chat/composer/draft-content/draft-content-store';
import { useArrival } from '@/lib/host/use-arrival';
import { mfToast } from '@/lib/toast';
import { useUiPrefs } from '@/store/ui-prefs';
import { takeTurn } from '../navigation-turn';
import { useStartSettled } from '../ws/use-start-settled';
import { useOpenNewThreadDraft } from './use-open-new-thread-draft';

/** A text to try again. Outside the component: a switch to another worker mounts a new one. */
const useAgain = create<{ selected: SelectedText | null }>(() => ({ selected: null }));

function sayNotAdded(selected: SelectedText): void {
  const onClick = () => useAgain.setState({ selected });
  mfToast.error('The selected text wasn’t added', { action: { label: 'Try again', onClick } });
}

/** Text selected in another app opens a new session that quotes it. The person says what to do with it. */
export function SelectedTextHost() {
  const { threads } = useAui();
  const openNewThreadDraft = useOpenNewThreadDraft();
  const settled = useStartSettled();
  const again = useAgain((s) => s.selected);
  const open = async (selected: SelectedText) => {
    const { text, from, shortened } = selected;
    const isCurrent = takeTurn();
    useUiPrefs.getState().setSidebarView('chats');
    await openNewThreadDraft({}).catch((error: unknown) => console.warn('[selected-text] no new session', error));
    const { newThreadId, mainThreadId } = threads.getState();
    if (!isCurrent() || !newThreadId || newThreadId !== mainThreadId) return sayNotAdded(selected);
    useDraftContent.getState().add(newThreadId, [{ kind: 'quote', quote: text, app: from ?? '', note: '' }], true);
    if (shortened)
      mfToast.warning('Only the start of the text was taken', { description: 'The selection was too long.' });
    requestAnimationFrame(focusVisibleComposer);
  };
  useArrival('text', (selected) => void open(selected), settled);
  const tryAgain = useEffectEvent((selected: SelectedText) => {
    useAgain.setState({ selected: null });
    void open(selected);
  });
  useEffect(() => {
    if (again && settled) tryAgain(again);
  }, [again, settled]);
  return null;
}
