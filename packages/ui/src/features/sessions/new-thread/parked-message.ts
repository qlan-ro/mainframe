/** What was typed in the open session waits for its return while another worker is active. In memory only, like the composer. */
import { useEffect } from 'react';
import { useAui, useAuiState } from '@assistant-ui/react';
import { putBound, takeBound, type BoundContent } from '@/features/chat/composer/draft-content/bound-content';
import { readLiveComposerState } from '@/features/chat/composer/read-live-composer-state';
import { useComposerSegments } from '@/features/chat/composer/segments/segment-store';
import { restoreDraft } from '@/features/chat/composer/unsent/restore-draft';
import type { SubmittedDraft } from '@/features/chat/composer/unsent/unsent-store';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { isWorkspace } from '@/lib/daemon/workspace';

const parked = new Map<string, { message: SubmittedDraft; bound: BoundContent }>();
const keyOf = (chatId: string) => `${getActiveDaemon().id}\n${chatId}`;

let park: (() => void) | undefined;

/** Before a daemon switch, while its stores still hold what was written. */
export function parkOpenMessage(): void {
  if (!isWorkspace(getActiveDaemon().id)) park?.();
}

export function useParkedMessage(): void {
  const aui = useAui();
  const threadId = useAuiState((s) => s.threads.mainThreadId);
  const chatId = useAuiState((s) => s.threadListItem?.remoteId);
  useEffect(() => {
    if (!threadId || !chatId) return;
    const waiting = parked.get(keyOf(chatId));
    parked.delete(keyOf(chatId));
    if (waiting) {
      restoreDraft(threadId, aui.composer, waiting.message);
      putBound(threadId, waiting.bound);
    }
    park = () => {
      const { text, attachments } = readLiveComposerState(aui.composer);
      const composition = useComposerSegments.getState().byThread[threadId];
      const bound = takeBound(threadId);
      parked.set(keyOf(chatId), {
        message: { text, attachments: [...attachments], composition, items: [], references: {} },
        bound,
      });
    };
    return () => {
      park = undefined;
    };
  }, [aui, threadId, chatId]);
}
