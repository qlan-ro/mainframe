import { Alert } from 'react-native';
import type { Chat } from '@qlan-ro/mainframe-types';
import { worktreeRemovalNotice } from '@qlan-ro/mainframe-client-core/sessions/worktree-removal';
import { useToastStore } from '../store/toast';
import { useServersStore } from '../store/servers';
import { archiveChat, discardChat, pinChat, restoreChat } from './api';
import { useChatsStore } from '../store/chats';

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
  const archive = () => {
    if (active()) performArchive(chat, server, done);
  };
  const stopping = chat.isRunning || chat.displayStatus === 'working' || chat.displayStatus === 'waiting';
  if (!chat.worktreePath && !stopping) return archive();
  const message = [stopping && 'This stops the agent.', chat.worktreePath && 'The worktree stays on the worker.']
    .filter(Boolean)
    .join(' ');
  Alert.alert('Archive session?', message, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Archive', onPress: archive },
  ]);
}

export function togglePin(id: string) {
  const chat = useChatsStore.getState().chats.find((c) => c.id === id);
  if (chat)
    void pinChat(id, !chat.pinned)
      .then(({ pinned }) => useChatsStore.getState().updateChat({ id, pinned }))
      .catch(() => Alert.alert('Could not change the pin', 'Check the worker connection and try again.'));
}

function performArchive(chat: Chat, server: string | null, done?: () => void) {
  const { updateChat } = useChatsStore.getState();
  updateChat({ id: chat.id, status: 'archived' });
  void archiveChat(chat.id, false)
    .then(({ worktree }) => {
      done?.();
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
      const notice = worktreeRemovalNotice(worktree);
      if (notice) Alert.alert(notice.title, notice.body);
    })
    .catch((error: unknown) => {
      if (useServersStore.getState().activeId === server) updateChat({ id: chat.id, status: chat.status });
      Alert.alert('Could not archive session', error instanceof Error ? error.message : undefined);
    });
}
