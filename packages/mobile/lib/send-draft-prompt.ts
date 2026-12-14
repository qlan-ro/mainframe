import { PromptConnectionLost, promptRequest } from '@qlan-ro/mainframe-client-core';
import type { Chat } from '@qlan-ro/mainframe-types';
import type { SelectedImage } from '../components/chat/Composer';
import { addMention, uploadAttachments } from './api';
import { activateSession, connectFacade } from './acp-session';
import { extractMentions } from './mention-token';
import { UnconfirmedSend } from './unconfirmed-send';

/** One first message across its attempts: a retry carries the same key and, once uploaded, the same files. */
export interface DraftSubmission {
  readonly key: string;
  attachmentIds?: string[];
}

export async function sendDraftPrompt(
  serverId: string,
  assertActiveServer: () => void,
  chat: Chat,
  text: string,
  images: SelectedImage[],
  metadata: { command?: { name: string; source: string; args?: string } } | undefined,
  submission: DraftSubmission,
) {
  const client = await connectFacade(serverId, chat.adapterId, assertActiveServer);
  try {
    await activateSession(client, chat, assertActiveServer);
    submission.attachmentIds ??= await uploadImages(chat.id, images, assertActiveServer);
    assertActiveServer();
    const meta = { attachmentIds: submission.attachmentIds, command: metadata?.command };
    await client.prompts
      .start(promptRequest(chat.id, text, meta, client.prompts.extensions, submission.key))
      .catch((error: unknown) => {
        throw error instanceof PromptConnectionLost ? new UnconfirmedSend() : error;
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

async function uploadImages(
  chatId: string,
  images: SelectedImage[],
  assertActiveServer: () => void,
): Promise<string[]> {
  if (!images.length) return [];
  const files = images.map(({ name, mediaType, base64 }) => ({ name, mediaType, data: base64 }));
  return (await uploadAttachments(chatId, files, assertActiveServer)).map(({ id }) => id);
}
