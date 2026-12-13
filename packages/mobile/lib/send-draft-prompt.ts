import { MAINFRAME_META_NAMESPACE, type Chat } from '@qlan-ro/mainframe-types';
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
  metadata?: { command?: { name: string; source: string; args?: string } },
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
    await client.prompt(chat.id, text, {
      _meta: {
        [MAINFRAME_META_NAMESPACE]: { attachmentIds: attachments.map(({ id }) => id), command: metadata?.command },
      },
    });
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
