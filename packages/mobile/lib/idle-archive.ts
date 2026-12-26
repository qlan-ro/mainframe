import { create } from 'zustand';
import { Alert } from 'react-native';
import type { Chat, IdleArchiveRequest } from '@qlan-ro/mainframe-types';
import { createChatsApi } from '@qlan-ro/mainframe-client-core/api/chats';
import { sessionUnchanged } from '@qlan-ro/mainframe-client-core/sessions/view-model/archive-decision';
import { chatToSessionItem } from '@qlan-ro/mainframe-client-core/sessions/view-model/chat-to-thread-custom';
import { useChatsStore } from '../store/chats';
import { useServersStore, type Server } from '../store/servers';
import { showToast } from '../store/toast';
import { workerClient } from './worker-client';

const WAIT_MS = 8_000;
const keyOf = (server: string | null, chat: string) => JSON.stringify([server, chat]);

/** Sessions off the list whose Undo time still runs. Their worker has not been told anything yet. */
export const useArchiving = create<ReadonlySet<string>>(() => new Set<string>());

export function withoutArchiving(chats: Chat[], server: string | null, archiving: ReadonlySet<string>): Chat[] {
  return archiving.size === 0 ? chats : chats.filter(({ id }) => !archiving.has(keyOf(server, id)));
}

/** The session's own worker, also after the phone switched to another one. */
async function chatsOn(server: Server) {
  const { http } = await workerClient(server, WAIT_MS);
  return createChatsApi(
    http,
    (init) => new URLSearchParams(init),
    (url) => url,
  );
}

/** When the side chat was last used. The parent does not change with it, and an archive deletes it for good. */
async function sideChatStamp(server: Server, { sideChatId: id }: Chat): Promise<IdleArchiveRequest['sideChat']> {
  if (!id) return null;
  return { id, updatedAt: (await (await chatsOn(server)).getChat(0, id)).updatedAt };
}

/** Archives `chat` once its Undo time has passed, unless it changed meanwhile or the worker can't confirm it didn't. */
export function archiveIdle(server: Server, chat: Chat, undone?: () => void): void {
  const key = keyOf(server.id, chat.id);
  if (useArchiving.getState().has(key)) return;
  useArchiving.setState((current) => new Set(current).add(key), true);
  const original = chatToSessionItem(chat);
  const isActive = () => useServersStore.getState().activeId === server.id;
  let changed = false;
  const unsubscribe = useChatsStore.subscribe(({ chats }) => {
    const current = isActive() && chats.find(({ id }) => id === chat.id);
    if (current && !sessionUnchanged(original, chatToSessionItem(current))) changed = true;
  });
  const sideBefore = sideChatStamp(server, chat).catch(() => undefined);

  const settle = () => {
    unsubscribe();
    useArchiving.setState((current) => new Set([...current].filter((item) => item !== key)), true);
  };
  const archive = async () => {
    const api = await chatsOn(server);
    const now = await api.getChat(0, chat.id);
    const sideChat = await sideBefore;
    if (sideChat === undefined) throw new Error('Check the worker connection and try again.');
    // Nothing may be awaited after this. The worker checks what happens from here on.
    if (changed || !sessionUnchanged(original, chatToSessionItem(now)))
      return showToast('The session changed. It wasn’t archived.');
    await api.archiveIdleChat(0, chat.id, {
      expectedUpdatedAt: now.updatedAt,
      sideChat,
      keepWorktree: now.worktreePath ?? null,
    });
    if (isActive()) useChatsStore.getState().updateChat({ id: chat.id, status: 'archived' });
  };
  showToast(
    chat.sideChatId ? 'Session archived. Its side chat will be deleted and can’t be restored.' : 'Session archived',
    () => {
      settle();
      if (isActive()) undone?.();
    },
    () =>
      void archive()
        .catch((error: unknown) =>
          Alert.alert('Could not archive session', error instanceof Error ? error.message : undefined),
        )
        .finally(settle),
  );
}
