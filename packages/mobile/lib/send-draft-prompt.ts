import { AcpFacadeClient, type ClientSocket } from '@qlan-ro/mainframe-client-core';
import { MAINFRAME_META_NAMESPACE, type Chat } from '@qlan-ro/mainframe-types';
import type { SelectedImage } from '../components/chat/Composer';
import { addMention, uploadAttachments } from './api';
import { ensureAuthReady, getActiveBaseUrl, getToken } from './auth';
import { useServersStore } from '../store/servers';
import { extractMentions } from './mention-token';

export async function sendDraftPrompt(
  chat: Chat,
  text: string,
  images: SelectedImage[],
  metadata?: { command?: { name: string; source: string; args?: string } },
) {
  await ensureAuthReady();
  const serverId = useServersStore.getState().activeId;
  const assertActiveServer = () => {
    if (useServersStore.getState().activeId !== serverId) throw new Error('Active server changed');
  };
  const base = await getActiveBaseUrl();
  assertActiveServer();
  if (!base || !serverId) throw new Error('Pairing required');
  const url = new URL(`/acp/${encodeURIComponent(chat.adapterId)}`, base.replace(/^http/, 'ws'));
  const token = await getToken(serverId);
  assertActiveServer();
  if (token) url.searchParams.set('token', token);
  const client = new AcpFacadeClient(
    {
      url: () => url.href,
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
  if (useServersStore.getState().activeId !== serverId) return;
  for (const mention of extractMentions(text)) {
    void addMention(chat.id, mention.kind, mention.name, mention.kind === 'file' ? mention.path : undefined).catch(
      () => {},
    );
  }
}
