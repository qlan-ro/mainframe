import type { Chat } from '@qlan-ro/mainframe-types';
import { createChatsApi, type ChatConfigPatch } from '@qlan-ro/mainframe-client-core/api/chats';
import { draftConfigValues } from '@qlan-ro/mainframe-client-core/sessions/session-config';
import { withDaemon } from '../../../lib/daemon-http';
import { applyChatSettings } from '../../../lib/acp-session-config';
import { useAdaptersStore } from '../../../store/adapters';

const query = () => new URLSearchParams();

/** Moves a chat to another provider: a session lives on one provider's connection, so this stays on REST. */
export const patchChatConfig = (chatId: string, body: ChatConfigPatch, assertActiveServer?: () => void) =>
  withDaemon((http) => createChatsApi(http, query, (url) => url).setChatConfig(0, chatId, body), assertActiveServer);

/** Seeds a freshly created chat with what was chosen while it was a draft; its provider is set at creation. */
export function persistDraftConfig(chat: Chat, config: Partial<Chat>, assertActiveServer?: () => void): Promise<void> {
  const adapter = useAdaptersStore.getState().adapters.find((a) => a.id === chat.adapterId);
  const model = adapter?.models?.find((m) => m.id === config.model);
  return applyChatSettings(chat, draftConfigValues(config, model), assertActiveServer);
}
