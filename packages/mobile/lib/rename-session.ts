import { Alert } from 'react-native';
import type { Chat } from '@qlan-ro/mainframe-types';
import { connectFacade } from './acp-session';
import { useChatsStore } from '../store/chats';
import { getActiveServerEpoch, useServersStore } from '../store/servers';

/**
 * Rename a chat over `session/set_title` with an optimistic store update. The
 * title the daemon stored replaces the optimistic one; a failure rolls it back and offers
 * the typed title again.
 */
export function renameSession(chat: Chat, title: string): void {
  const trimmed = title.trim();
  if (!trimmed || trimmed === chat.title) return;

  const { updateChat } = useChatsStore.getState();
  const previousTitle = chat.title;
  updateChat({ id: chat.id, title: trimmed });

  setStoredTitle(chat, trimmed).then(
    (stored) => updateChat({ id: chat.id, title: stored }),
    (err: unknown) => {
      console.warn('[sessions] rename failed', err);
      updateChat({ id: chat.id, title: previousTitle });
      Alert.alert('Could not rename session', err instanceof Error ? err.message : undefined, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Try again', onPress: () => renameSession(chat, trimmed) },
      ]);
    },
  );
}

async function setStoredTitle(chat: Chat, title: string): Promise<string> {
  const serverId = useServersStore.getState().activeId;
  if (!serverId) throw new Error('Pairing required');
  const serverEpoch = getActiveServerEpoch();
  const assertActiveServer = () => {
    if (getActiveServerEpoch() !== serverEpoch) throw new Error('Active server changed');
  };
  const client = await connectFacade(serverId, chat.adapterId, assertActiveServer);
  try {
    const stored = await client.setSessionTitle(chat.id, title);
    assertActiveServer();
    return stored;
  } finally {
    client.disconnect();
  }
}
