import type { EmbedComposerCommand } from '@qlan-ro/mainframe-client-core/embed/bridge';
import { toAttachment } from '@/features/chat/composer/attachment-adapter';
import type { AcpChatController } from '@/features/chat/controller/acp-chat-controller';
import { withSendKey, withSteer } from '@/features/chat/controller/steer';
import { chatAwaitsPhoneUpload, endPhoneUpload, expectPhoneUpload } from '@/features/chat/controller/phone-uploads';

type Controller = Pick<AcpChatController, 'getState' | 'subscribeState' | 'sendMessage'>;
type SendCommand = Extract<EmbedComposerCommand, { type: 'send' }>;

function write(controller: Controller, { text, images = [], steer, key }: SendCommand) {
  return controller.sendMessage(
    {
      role: 'user',
      content: [{ type: 'text', text }],
      attachments: images.map(({ name, mediaType, base64: data }, i) => toAttachment({ name, mediaType, data }, i)),
      createdAt: new Date(),
      metadata: { custom: {} },
      parentId: null,
      sourceId: null,
      runConfig: withSendKey(steer ? withSteer(undefined) : undefined, key),
    },
    { inTranscript: true },
  );
}

/** Settles once the conversation holds the message, whether or not it is out. */
function shown(controller: Controller, key: string): Promise<true> {
  return new Promise((resolve) => {
    const look = () => {
      if (!controller.getState().pendingUserMessages[key]) return;
      unsubscribe();
      resolve(true);
    };
    const unsubscribe = controller.subscribeState(look);
    look();
  });
}

export async function submitSend(controller: Controller, command: SendCommand) {
  const { key, images, attachmentIds, uploading } = command;
  const { chatId } = controller.getState();
  const ids = attachmentIds?.length === images?.length ? attachmentIds : undefined;
  const fromPhone = !!images?.length && (!!ids || !!uploading);
  const behind = chatAwaitsPhoneUpload(chatId);
  if (fromPhone || behind) expectPhoneUpload({ key, chatId, attachmentIds: ids, placeOnly: !fromPhone });
  const waits = behind || (fromPhone && !ids);
  const sent = write(controller, command)
    .then(
      () => true as const,
      (error: unknown) => {
        if (controller.getState().pendingUserMessages[key]?.status !== 'failed') throw error;
        return 'send_failed' as const;
      },
    )
    .finally(() => endPhoneUpload(key));
  // The phone's box is free as soon as the message stands in the chat: its pictures may take minutes.
  return waits ? Promise.race([sent, shown(controller, key)]) : sent;
}
