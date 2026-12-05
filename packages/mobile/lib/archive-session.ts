import { Alert } from 'react-native';
import type { Chat } from '@qlan-ro/mainframe-types';
import { archiveChat } from './api';
import { useChatsStore } from '../store/chats';

/**
 * Archive a chat with the same UX as the desktop:
 * - If the chat has a worktree, prompt the user whether to also delete it.
 * - Optimistically remove the chat from the store; restore on API failure.
 *
 * @param chat   The chat to archive.
 * @param close  Called to reset the swipeable row when the user cancels.
 */
export function archiveSessionWithConfirm(chat: Chat, close: () => void): void {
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
  const { removeChat, addChat } = useChatsStore.getState();
  removeChat(chat.id);
  archiveChat(chat.id, deleteWorktree).catch((err: unknown) => {
    console.warn('[sessions] archive failed', err);
    addChat(chat);
  });
}
