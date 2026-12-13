import { AcpFacadeClient, acpSocketUrl, promptRequest, type ClientSocket } from '@qlan-ro/mainframe-client-core';
import type { Chat } from '@qlan-ro/mainframe-types';
import type { SelectedImage } from '../components/chat/Composer';
import { addMention, uploadAttachments } from './api';
import { getActiveBaseUrl, getToken } from './auth';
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
  const base = await getActiveBaseUrl();
  assertActiveServer();
  if (!base) throw new Error('Pairing required');
  const token = await getToken(serverId);
  assertActiveServer();
  const url = acpSocketUrl(base, chat.adapterId, token);
  const client = new AcpFacadeClient(
    {
      url: () => url,
      createSocket: (address) => new WebSocket(address) as unknown as ClientSocket,
      clientInfo: { name: 'mainframe-mobile', version: '1' },
    },
    {
      schedule(callback, delay) {
        const timer = setTimeout(callback, delay);
        return () => clearTimeout(timer);
      },
      socketErrorMessage: () => 'Could not connect to the paired server',
      decodeBase64: (data) => Uint8Array.from(atob(data), (character) => character.charCodeAt(0)),
      warn: (message) => console.warn(message),
      reportListenerFailure: (message) => console.warn(message),
    },
  );
  try {
    await client.ensureConnected();
    assertActiveServer();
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
