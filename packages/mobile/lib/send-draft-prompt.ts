import { promptRequest } from '@qlan-ro/mainframe-client-core';
import type { Chat } from '@qlan-ro/mainframe-types';
import type { SelectedImage } from '../components/chat/Composer';
import { addMention, uploadAttachments } from './api';
import { activateSession, connectFacade } from './acp-session';
import { extractMentions } from './mention-token';

export async function sendDraftPrompt(
  serverId: string,
  assertActiveServer: () => void,
  chat: Chat,
  text: string,
  images: SelectedImage[],
  metadata: { command?: { name: string; source: string; args?: string } } | undefined,
  /** The send's idempotency key: the same for a retry of the same message. */
  key: string,
) {
  const client = await connectFacade(serverId, chat.adapterId, assertActiveServer);
  try {
    await activateSession(client, chat, assertActiveServer);
    const attachments = images.length
      ? await uploadAttachments(
          chat.id,
          images.map(({ name, mediaType, base64 }) => ({ name, mediaType, data: base64 })),
          assertActiveServer,
        )
      : [];
    assertActiveServer();
    const meta = { attachmentIds: attachments.map(({ id }) => id), command: metadata?.command };
    await client.prompts.start(promptRequest(chat.id, text, meta, client.prompts.extensions, key));
  } finally {
    client.disconnect();
  }
  assertActiveServer();
  for (const mention of extractMentions(text)) {
    void addMention(
      chat.id,
      mention.kind,
      mention.name,
      mention.kind === 'file' ? mention.path : undefined,
      assertActiveServer,
    ).catch(() => {});
  }
}
