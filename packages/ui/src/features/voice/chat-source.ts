import { NotSentError } from '@qlan-ro/mainframe-client-core';
import { voiceChatState, type VoiceChatSource } from '@qlan-ro/mainframe-client-core/voice/chat-target';
import { holdDraft } from '@/features/sessions/new-thread/held-drafts';
import type { AcpChatController } from '@/features/chat/controller/acp-chat-controller';

/** `create` makes the daemon chat of a new session, which has none until its first message. */
export function chatVoiceSource(controller: AcpChatController, create: () => Promise<unknown>): VoiceChatSource {
  return {
    chatId: controller.getDaemonId(),
    async submit(text, key) {
      if (!controller.hasRemoteId()) {
        await create().catch(() => {
          throw new NotSentError('The session could not be created.');
        });
      }
      return controller.sendKeyed(text, key, { turnContext: { spoken: true } });
    },
    stop: () => controller.cancel(),
    getState: () => voiceChatState(controller.getState()),
    subscribe(listener) {
      const stops = [controller.subscribeState(listener), controller.subscribeLive(), controller.holdActive()];
      if (!controller.hasRemoteId()) stops.push(holdDraft(controller.getThreadId()));
      return () => stops.forEach((stop) => stop());
    },
  };
}
