import { create } from 'zustand';
import { Alert } from 'react-native';
import type { Chat } from '@qlan-ro/mainframe-types';
import { worktreeRemovalNotice } from '@qlan-ro/mainframe-client-core/sessions/worktree-removal';
import { useToastStore } from '../store/toast';
import { useServersStore } from '../store/servers';
import { archiveChat, discardChat, pinChat, restoreChat } from './api';
import { useChatsStore } from '../store/chats';

export const useWorktreeArchive = create<{
  path: string;
  stopping: boolean;
  archive: (remove: boolean) => void;
} | null>(() => null);

export function archiveSessionWithConfirm(chat: Chat, close: () => void, done?: () => void): void {
  const server = useServersStore.getState().activeId;
  const active = () => useServersStore.getState().activeId === server;
  close();
  if (chat.temporary) {
    Alert.alert('Discard session?', 'This deletes the temporary session and its messages.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Discard',
        style: 'destructive',
        onPress: () => {
          if (active())
            void discardChat(chat.id)
              .then(() => {
                useChatsStore.getState().removeChat(chat.id);
                done?.();
              })
              .catch(() => Alert.alert('Could not discard session'));
        },
      },
    ]);
    return;
  }
  const archive = (remove = false) => {
    if (active()) performArchive(chat, server, remove, done);
  };
  const stopping = chat.isRunning || chat.displayStatus === 'working' || chat.displayStatus === 'waiting';
  if (chat.worktreePath)
    return useWorktreeArchive.setState({ path: chat.worktreePath, stopping: Boolean(stopping), archive }, true);
  if (!stopping) return archive();
  Alert.alert('Archive session?', 'This stops the agent.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Archive', onPress: () => archive() },
  ]);
}

export function togglePin(id: string) {
  const chat = useChatsStore.getState().chats.find((c) => c.id === id);
  if (chat)
    void pinChat(id, !chat.pinned)
      .then(({ pinned }) => useChatsStore.getState().updateChat({ id, pinned }))
      .catch(() => Alert.alert('Could not change the pin', 'Check the worker connection and try again.'));
}

function performArchive(chat: Chat, server: string | null, remove: boolean, done?: () => void) {
  const { updateChat } = useChatsStore.getState();
  updateChat({ id: chat.id, status: 'archived' });
  void archiveChat(chat.id, remove)
    .then(({ worktree }) => {
      done?.();
      const notice = worktreeRemovalNotice(worktree);
      if (notice) Alert.alert(notice.title, notice.body);
      if (worktree === 'removed' || worktree === 'branch_kept') return;
      useToastStore.getState().show('Session archived', () => {
        if (useServersStore.getState().activeId !== server)
          return Alert.alert('Switch back to the original worker to restore this session.');
        void restoreChat(chat.id)
          .then((restored) => {
            useChatsStore.getState().addChat(restored);
            updateChat(restored);
          })
          .catch(() => Alert.alert('Could not restore session', 'Check the worker connection and try again.'));
      });
    })
    .catch((error: unknown) => {
      if (useServersStore.getState().activeId === server) updateChat({ id: chat.id, status: chat.status });
      Alert.alert('Could not archive session', error instanceof Error ? error.message : undefined);
    });
}
