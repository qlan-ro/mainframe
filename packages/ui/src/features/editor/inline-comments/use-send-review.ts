import { useCallback } from 'react';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { chatControllerRegistry } from '@/features/sessions/runtime/chat-controller-registry';
import { formatReviews, type FileReview } from '@/lib/editor/format-line-comment';
import { useActiveDraftConfig } from '@/features/sessions/use-active-draft-config';
import { useAui, type AppendMessage } from '@assistant-ui/react';
import { sendFailureReason } from '@/features/chat/controller/describe-send-error';
import { add, change, delivered, outboxMetadata } from '@/features/chat/outbox/outbox';
import { mfToast } from '@/lib/toast';

/**
 * 'held': its session's outbox has it, so the notes can go; it says "Sent" itself once the agent has it. 'no-session'
 * and 'read-only' (a delegated task's chat): nothing was sent, so every note and draft stays.
 */
export type SendReviewOutcome = 'held' | 'no-session' | 'read-only' | 'empty';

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

      const text = formatReviews(reviews);
      const id = add({
        chat: targetId,
        message: { text },
        ...(chatConfig && { temporary: chatConfig.temporary === true }),
      });
      const message: AppendMessage = {
        role: 'user',
        content: [{ type: 'text', text }],
        attachments: [],
        metadata: outboxMetadata(id),
        createdAt: new Date(),
        parentId: null,
        sourceId: null,
        runConfig: undefined,
      };

      void delivered(id).then((accepted) => accepted && mfToast.success('Sent to the agent'));
      controller.sendMessage(message).catch((error: unknown) => {
        console.warn('[editor] review send failed', error);
        change(id, ['sending'], () => ({ state: 'failed', reason: sendFailureReason(error) }));
      });
      return 'held';
    },
    [chatId, draft, aui, port],
  );
}
