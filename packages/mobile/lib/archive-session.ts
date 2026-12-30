import { create } from 'zustand';
import { Alert } from 'react-native';
import type { Chat } from '@qlan-ro/mainframe-types';
import { archiveStopsWork } from '@qlan-ro/mainframe-client-core/sessions/view-model/archive-decision';
import { chatToSessionItem } from '@qlan-ro/mainframe-client-core/sessions/view-model/chat-to-thread-custom';
import { worktreeRemovalNotice } from '@qlan-ro/mainframe-client-core/sessions/worktree-removal';
import { showToast } from '../store/toast';
import { activeServer, useServersStore } from '../store/servers';
import { archiveChat, discardChat, pinChat } from './api';
import { archiveIdle } from './idle-archive';
import { useChatsStore } from '../store/chats';

/** The session whose worktree the open sheet asks about. */
export const useWorktreeArchive = create<{
  chat: Chat;
  path: string;
  /** `lost` are the files the person was told go with the worktree. Null keeps it. */
  archive: (lost: string[] | null) => void;
} | null>(() => null);

const stopsWork = (chat: Chat) => archiveStopsWork(chatToSessionItem(chat));

/** What archiving stops, and what it deletes for good besides a worktree. Empty when it does neither. */
export function archiveWarning(chat: Chat): string {
  return [
    stopsWork(chat) && 'Archiving stops this session, its background tasks and the agents it started.',
    chat.sideChatId && 'Its side chat is deleted and can’t be restored.',
  ]
    .filter(Boolean)
    .join(' ');
}

/** `leave` runs once the session goes. What it returns brings the person back to it on Undo. */
export function archiveSessionWithConfirm(chat: Chat, close: () => void, leave?: () => (() => void) | undefined): void {
  const server = activeServer();
  const active = () => useServersStore.getState().activeId === server?.id;
  close();
  if (chat.temporary) return confirmDiscard(chat, active, leave);
  const archive = (lost: string[] | null = null) => {
    if (!server || !active()) return;
    const now = useChatsStore.getState().chats.find(({ id }) => id === chat.id) ?? chat;
    if (lost || stopsWork(now)) archiveNow(now, lost, active, leave);
    else archiveIdle(server, now, leave?.());
  };
  if (chat.worktreePath) return useWorktreeArchive.setState({ chat, path: chat.worktreePath, archive }, true);
  if (!stopsWork(chat)) return archive();
  Alert.alert('Archive session?', archiveWarning(chat), [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Archive', onPress: () => archive() },
  ]);
}

function confirmDiscard(chat: Chat, active: () => boolean, leave?: () => void): void {
  const discard = () => {
    if (!active()) return;
    void discardChat(chat.id)
      .then(() => {
        useChatsStore.getState().removeChat(chat.id);
        leave?.();
      })
      .catch(() => Alert.alert('Could not discard session'));
  };
  Alert.alert('Discard session?', 'This deletes the temporary session and its messages.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Discard', style: 'destructive', onPress: discard },
  ]);
}

export function togglePin(id: string) {
  const chat = useChatsStore.getState().chats.find((c) => c.id === id);
  if (chat)
    void pinChat(id, !chat.pinned)
      .then(({ pinned }) => useChatsStore.getState().updateChat({ id, pinned }))
      .catch(() => Alert.alert('Could not change the pin', 'Check the worker connection and try again.'));
}

/** Stops the session or deletes its worktree, as the person confirmed. Neither comes back, so there is no Undo. */
function archiveNow(chat: Chat, lost: string[] | null, active: () => boolean, leave?: () => void) {
  const { updateChat } = useChatsStore.getState();
  updateChat({ id: chat.id, status: 'archived' });
  void archiveChat(chat.id, lost !== null, lost ?? [])
    .then(({ worktree }) => {
      leave?.();
      const notice = worktreeRemovalNotice(worktree);
      if (notice) Alert.alert(notice.title, notice.body);
      else showToast('Session archived');
    })
    .catch((error: unknown) => {
      if (active()) updateChat({ id: chat.id, status: chat.status });
      Alert.alert('Could not archive session', error instanceof Error ? error.message : undefined);
    });
}
