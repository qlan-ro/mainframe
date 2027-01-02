import { Alert } from 'react-native';
import { ApiRequestError } from '@qlan-ro/mainframe-client-core/api/http';
import { SCHEDULED_WORK } from '@qlan-ro/mainframe-types';
import { switchChatProvider } from './api';
import { useChatsStore } from '../store/chats';
import { showToast } from '../store/toast';

/**
 * Continues the chat on another provider. Server-authoritative: the chat in the store only changes
 * to what the daemon answers, never optimistically. A refusal shows the daemon's own message.
 */
export async function switchProvider(
  chatId: string,
  adapterId: string,
  model: string,
  endScheduled?: true,
): Promise<void> {
  try {
    const body = { adapterId, model, ...(endScheduled && { endScheduled }) };
    useChatsStore.getState().updateChat(await switchChatProvider(chatId, body));
  } catch (err) {
    if (err instanceof ApiRequestError && err.code === SCHEDULED_WORK) {
      Alert.alert('Switch and end scheduled work?', err.message, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Switch', style: 'destructive', onPress: () => void switchProvider(chatId, adapterId, model, true) },
      ]);
      return;
    }
    console.warn('[switch-provider] switch failed', err);
    showToast(`Could not switch provider: ${err instanceof Error ? err.message : String(err)}`);
  }
}
