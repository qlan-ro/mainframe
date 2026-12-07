import { Alert } from 'react-native';
import type { Chat } from '@qlan-ro/mainframe-types';
import { archiveChat, discardChat } from './api';
import { useChatsStore } from '../store/chats';

export function archiveSessionWithConfirm(chat: Chat, close: () => void): void {
  if (chat.temporary) {
    close();
    void discardChat(chat.id)
      .then(() => useChatsStore.getState().removeChat(chat.id))
      .catch(() => Alert.alert('Could not discard session'));
    return;
  }
  if (chat.worktreePath) {
    Alert.alert('Archive session?', `This session has a worktree at:\n${chat.worktreePath}`, [
      { text: 'Cancel', style: 'cancel', onPress: close },
      { text: 'Archive only', onPress: () => performArchive(chat, false) },
      {
        text: 'Archive + delete worktree',
        style: 'destructive',
        onPress: () => performArchive(chat, true),
      },
    ]);
    return;
  }
  performArchive(chat, true);
}

function performArchive(chat: Chat, deleteWorktree: boolean): void {
  const { updateChat } = useChatsStore.getState();
  updateChat({ id: chat.id, status: 'archived' });
  void archiveChat(chat.id, deleteWorktree).catch(() => {
    updateChat({ id: chat.id, status: chat.status });
    Alert.alert('Could not archive session');
  });
}
