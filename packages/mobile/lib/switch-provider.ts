import { switchChatProvider } from './api';
import { useChatsStore } from '../store/chats';
import { showToast } from '../store/toast';

/**
 * Continues the chat on another provider. Server-authoritative: the chat in the store only changes
 * to what the daemon answers, never optimistically. A refusal shows the daemon's own message.
 */
export async function switchProvider(chatId: string, adapterId: string, model: string): Promise<void> {
  try {
    useChatsStore.getState().updateChat(await switchChatProvider(chatId, { adapterId, model }));
  } catch (err) {
    console.warn('[switch-provider] switch failed', err);
    showToast(`Could not switch provider: ${err instanceof Error ? err.message : String(err)}`);
  }
}
