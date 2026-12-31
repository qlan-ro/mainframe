import type { FileReference } from '@qlan-ro/mainframe-types';
import { NotSentError } from '@qlan-ro/mainframe-client-core';
import { adapterCanSteer } from '@qlan-ro/mainframe-client-core/controller/can-steer';
import { chatControllerRegistry } from '@/features/sessions/runtime/chat-controller-registry';
import type { UploadAttachmentItem } from '@/lib/api/attachments';
import { getChat } from '@/lib/api/chats';
import { useAdaptersStore } from '@/store/adapters';
import { useUiPrefs } from '@/store/ui-prefs';
import { toAttachment } from '../composer/attachment-adapter';
import { withFileReference } from '../file-reference/file-reference-store';
import { change, drop, recordsOf, useOutbox } from '../outbox/outbox';
import type { OutboxRecord } from '../outbox/record';
import type { AcpChatController } from './acp-chat-controller';
import { keyedMessageId } from './keyed-message-id';
import { withSendKey, withSteer } from './steer';

export interface MessageFromElsewhere {
  /** The same for every try of one message, so the worker takes it once. */
  key: string;
  text: string;
  attachments?: UploadAttachmentItem[];
  file?: FileReference;
}

function refusal({ state, reason }: OutboxRecord): string {
  if (state === 'returned') return 'The chat was stopped before your message arrived. Send it again.';
  return reason ?? 'Couldn’t send your message. Try again.';
}

/** Once the worker has it, in the conversation or in its queue. Otherwise nothing of it stays in that chat. */
async function taken(controller: AcpChatController, key: string): Promise<void> {
  const chatId = controller.getDaemonId();
  const messageId = await keyedMessageId(chatId, key);
  await new Promise<void>((resolve, reject) => {
    const look = () => {
      const record = recordsOf(chatId).find((r) => r.key === key);
      const { queued } = controller.getState().interactions;
      const waits = Object.values(queued).some((row) => row.messageId === messageId);
      if (record?.state === 'sending' && !waits) return;
      stops.forEach((stop) => stop());
      if (record && record.state !== 'sending') {
        drop(record.id);
        return reject(new NotSentError(refusal(record)));
      }
      // From here on it is that chat's own message, also when it comes back.
      if (record) change(record.id, ['sending'], () => ({ bubble: undefined }));
      resolve();
    };
    const stops = [useOutbox.subscribe(look), controller.subscribeState(look)];
    look();
  });
}

/**
 * Sends a message written in another chat's box as if it was typed in `chatId`: with that chat's context, behind or
 * into its running turn. Rejects with a sentence for the person, who still has the message where they wrote it.
 */
export async function sendFromElsewhere(chatId: string, port: number, message: MessageFromElsewhere): Promise<void> {
  const { key, text, attachments = [], file } = message;
  const controller = chatControllerRegistry.getOrCreate(chatId, port);
  const release = controller.holdActive();
  try {
    await controller.load();
    // Nobody has this chat open, so what it last knew of its folder can be old.
    const { directoryMissing } = await getChat(port, chatId);
    if (directoryMissing) throw new NotSentError('The project’s folder is missing, so nothing was sent.');
    if (controller.getState().chatConfig?.directoryMissing) await controller.refresh();
    const { chatConfig, runState } = controller.getState();
    const canSteer = adapterCanSteer(Object.values(useAdaptersStore.getState().byId), chatConfig?.adapterId);
    const steers = runState.type === 'running' && canSteer && useUiPrefs.getState().enterWhileRunning === 'steer';
    const keyed = withSendKey(steers ? withSteer(undefined) : undefined, key);
    const sent = controller.sendMessage(
      {
        role: 'user',
        content: [{ type: 'text', text }],
        attachments: attachments.map(toAttachment),
        createdAt: new Date(),
        metadata: { custom: {} },
        parentId: null,
        sourceId: null,
        runConfig: file ? withFileReference(keyed, file) : keyed,
      },
      { inTranscript: true },
    );
    // Its record says why it failed.
    await sent.catch((error: unknown) => console.warn('[chat] a message from another chat was not sent', error));
    await taken(controller, key);
  } finally {
    release();
  }
}
