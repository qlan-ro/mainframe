import { getChatSession } from './acp/sessions';
import { uploadAttachments, addMention } from './api';
import { showToast } from '../store/toast';
import { useChatsStore } from '../store/chats';
import { usePendingSendsStore } from '../store/pending-sends';
import { userMessageIds } from './pending-sends';
import { extractMentions } from './mention-token';
import type { SelectedImage } from '../components/chat/Composer';

export interface SendMetadata {
  command?: { name: string; source: string; args?: string };
}

/**
 * Upload any attachments, send the prompt over the facade, and register
 * @mentions. Shared by the live chat (useChatSession) and the draft's first
 * send, which creates the daemon chat then routes its opening message here.
 */
export async function sendChatMessage(
  chatId: string,
  content: string,
  images?: SelectedImage[],
  metadata?: SendMetadata,
): Promise<void> {
  // On screen at once, with its images; the daemon's echo replaces it (see mergePendingSends).
  const pendingId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const pendingSends = usePendingSendsStore.getState();
  const chats = useChatsStore.getState();
  pendingSends.add(chatId, {
    id: pendingId,
    text: content,
    images: (images ?? [])
      .filter((img) => img.mediaType.startsWith('image/'))
      .map((img) => ({ mediaType: img.mediaType, data: img.base64 })),
    timestamp: new Date().toISOString(),
    baselineIds: userMessageIds(chats.messages.get(chatId) ?? []),
    sentWhileRunning: chats.runStates.get(chatId) === 'running',
  });

  let attachmentIds: string[] | undefined;
  if (images?.length) {
    try {
      const uploaded = await uploadAttachments(
        chatId,
        images.map((img) => ({ name: img.name, mediaType: img.mediaType, data: img.base64 })),
      );
      attachmentIds = uploaded.map((a) => a.id);
    } catch (err) {
      console.warn('[send-message] attachment upload failed:', err);
    }
  }

  try {
    await getChatSession(chatId).prompt(content, {
      ...(attachmentIds ? { attachmentIds } : {}),
      ...(metadata?.command ? { command: metadata.command } : {}),
    });
  } catch (err) {
    console.warn('[send-message] prompt failed:', err);
    pendingSends.remove(chatId, [pendingId]);
    showToast('Message not sent — check the connection and try again');
    return;
  }

  for (const mention of extractMentions(content)) {
    if (mention.kind === 'file') {
      addMention(chatId, 'file', mention.name, mention.path).catch(() => {});
    } else {
      addMention(chatId, 'agent', mention.name).catch(() => {});
    }
  }
}
