import { NotSentError } from '@qlan-ro/mainframe-client-core';
import { ApiRequestError } from '@qlan-ro/mainframe-client-core/api/http';
import { sessionCwd } from '@qlan-ro/mainframe-client-core/sessions/session-cwd';
import type { Chat } from '@qlan-ro/mainframe-types';
import { useChatsStore } from '../../store/chats';
import type { Server } from '../../store/servers';
import { projectPathOn, readChatOn } from '../worker-projects';

/** Where a chat runs right now: both its provider and its folder can change while voice is on. */
export interface ChatPlace {
  readonly chat: Chat;
  readonly cwd: string;
}

/** Asks the chat's own worker, which need not be the one the app is connected to. `gone`: archived or deleted. */
export function chatLocator(server: Server, chatId: string, gone: () => void): () => Promise<ChatPlace> {
  const paths = new Map<string, string | undefined>();
  const projectPath = async (id: string) => {
    if (!paths.has(id)) paths.set(id, await projectPathOn(server, id));
    return paths.get(id);
  };
  const read = async () => {
    try {
      return await readChatOn(server, chatId);
    } catch (error) {
      if (error instanceof ApiRequestError && error.status === 404) return undefined;
      throw error;
    }
  };
  return async () => {
    const chat = await read();
    if (!chat || chat.status === 'archived') {
      gone();
      throw new NotSentError('The session was archived or deleted.');
    }
    const cwd = sessionCwd(chat, undefined) ?? (chat.noProject ? null : await projectPath(chat.projectId));
    if (!cwd) throw new Error('The session has no known working directory');
    return { chat, cwd };
  };
}

/** Hears that the chat may have moved. Only the connected worker tells the app. */
export function watchChatPlace(chatId: string, moved: () => void): () => void {
  const placeOf = (chats: readonly Chat[]) => {
    const chat = chats.find(({ id }) => id === chatId);
    return chat && JSON.stringify([chat.adapterId, chat.worktreePath, chat.scratchPath, chat.boundProjectPath]);
  };
  return useChatsStore.subscribe((next, previous) => {
    if (next.chats === previous.chats) return;
    const place = placeOf(next.chats);
    if (place !== undefined && place !== placeOf(previous.chats)) moved();
  });
}
