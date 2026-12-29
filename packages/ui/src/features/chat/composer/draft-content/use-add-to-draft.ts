/** What the chat and the workspace add to the message being written. False when there is no message to add to. */
import { useCallback } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { mfToast } from '@/lib/toast';
import type { SessionCustom } from '@/features/sessions/view-model/chat-to-thread-custom';
import { useActiveThreadId } from '../../runtime/use-active-thread-id';
import { useDraftContent, type NewDraftItem } from './draft-content-store';

export function useAddToDraft(): (items: readonly NewDraftItem[], quiet?: boolean) => boolean {
  const threadId = useActiveThreadId();
  const readOnly = useAuiState((s) => (s.threadListItem?.custom as SessionCustom | undefined)?.delegation != null);

  return useCallback(
    (items, quiet) => {
      if (items.length === 0) return true;
      if (threadId == null || readOnly) {
        mfToast.warning(readOnly ? 'This session is read-only' : 'Open a session first', {
          description: 'There is no message to add this to.',
        });
        return false;
      }
      useDraftContent.getState().add(threadId, items, quiet);
      // Its card says so when the composer is on screen.
      if (document.querySelector('[data-mf-composer-input]') == null) mfToast.success('Added to your message');
      return true;
    },
    [threadId, readOnly],
  );
}

export function useAddQuote(): (quote: string, source?: string, markdown?: boolean) => boolean {
  const add = useAddToDraft();
  return useCallback((quote, source, markdown) => add([{ kind: 'quote', quote, source, markdown, note: '' }]), [add]);
}
