import { Alert } from 'react-native';
import { getChatSegments, switchChatProvider } from './api';
import { describeProviderSwitch, hasEarlierSession } from './chat-segments';
import { useChatsStore } from '../store/chats';
import { showToast } from '../store/toast';

export interface ProviderSwitchRequest {
  chatId: string;
  fromName: string;
  toAdapterId: string;
  toName: string;
  model: string;
}

interface ConfirmCopy {
  title: string;
  body: string;
  confirmLabel: string;
}

function confirmWithAlert(copy: ConfirmCopy): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(
      copy.title,
      copy.body,
      [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        { text: copy.confirmLabel, onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

/**
 * Confirm, then continue the chat on another provider. Server-authoritative:
 * the chat in the store only changes to what the daemon answers (its
 * `chat.updated` event says the same), never optimistically. A refusal shows
 * the daemon's own message and changes nothing.
 */
export async function switchProviderWithConfirm(
  req: ProviderSwitchRequest,
  confirm: (copy: ConfirmCopy) => Promise<boolean> = confirmWithAlert,
): Promise<void> {
  // The copy only differs in wording; the switch itself works without the segment list.
  const segments = await getChatSegments(req.chatId).catch(() => []);
  const copy = describeProviderSwitch(req.fromName, req.toName, hasEarlierSession(segments, req.toAdapterId));
  if (!(await confirm(copy))) return;
  try {
    const chat = await switchChatProvider(req.chatId, { adapterId: req.toAdapterId, model: req.model });
    useChatsStore.getState().updateChat(chat);
  } catch (err) {
    console.warn('[switch-provider] switch failed', err);
    showToast(`Could not switch provider: ${err instanceof Error ? err.message : String(err)}`);
  }
}
