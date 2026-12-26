import { useCallback } from 'react';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { chatControllerRegistry } from '@/features/sessions/runtime/chat-controller-registry';
import { formatReviews, type FileReview } from '@/lib/editor/format-line-comment';
import { useActiveDraftConfig } from '@/features/sessions/use-active-draft-config';
import { useAui, type AppendMessage } from '@assistant-ui/react';
import { getUnsent, unsentMetadata } from '@/features/chat/composer/unsent/unsent-store';

/**
 * 'held': it did not go in, and is now an unsent message of its session, so the
 * notes can go. 'no-session' signals the caller to keep every note and draft intact — the
 * send never reached the daemon, so nothing was submitted to clear. So does
 * 'read-only' (a delegated task's chat).
 */
export type SendReviewOutcome = 'sent' | 'held' | 'no-session' | 'read-only' | 'empty';

export function useSendReview() {
  const port = useDaemonPort();
  const { chatId } = useActiveIdentity();
  const draft = useActiveDraftConfig();
  const aui = useAui();

  return useCallback(
    async (reviews: readonly FileReview[]): Promise<SendReviewOutcome> => {
      if (!chatId && !draft) {
        console.warn('[editor] no active chatId, skipping review send');
        return 'no-session';
      }
      if (reviews.every(({ items }) => items.length === 0)) return 'empty';

      // Draft (`__LOCALID_*`, no messages yet): create the daemon chat through
      // aui's awaitable initialize seam so the item gets its remoteId stamped.
      let targetId = chatId;
      if (!targetId) {
        const { remoteId } = await aui.threadListItem().initialize();
        targetId = remoteId;
      }
      const controller = chatControllerRegistry.getOrCreate(targetId, port);
      const { chatConfig } = controller.getState();
      if (chatConfig?.delegation) return 'read-only';

      const unsentId = crypto.randomUUID();
      const message: AppendMessage = {
        role: 'user',
        content: [{ type: 'text', text: formatReviews(reviews) }],
        attachments: [],
        metadata: unsentMetadata(unsentId),
        createdAt: new Date(),
        parentId: null,
        sourceId: null,
        runConfig: undefined,
      };

      try {
        await controller.sendMessage(message);
      } catch (error) {
        if (!getUnsent(unsentId)?.failure) throw error;
        console.warn('[editor] review send failed', error);
      }
      return getUnsent(unsentId)?.failure ? 'held' : 'sent';
    },
    [chatId, draft, aui, port],
  );
}
