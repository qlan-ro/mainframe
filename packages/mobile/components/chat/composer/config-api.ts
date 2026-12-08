import type { Chat, EffortLevel, SessionTuning } from '@qlan-ro/mainframe-types';
import { createChatsApi, type ChatConfigPatch } from '@qlan-ro/mainframe-client-core/api/chats';
import { withDaemon } from '../../../lib/daemon-http';

const query = () => new URLSearchParams();

export const patchChatConfig = (chatId: string, body: ChatConfigPatch, assertActiveServer?: () => void) =>
  withDaemon((http) => createChatsApi(http, query, (url) => url).setChatConfig(0, chatId, body), assertActiveServer);

export const patchChatEffort = (chatId: string, effort: EffortLevel | null, assertActiveServer?: () => void) =>
  patchChatTuning(chatId, { effort }, assertActiveServer);

export const patchChatTuning = (chatId: string, tuning: SessionTuning, assertActiveServer?: () => void) =>
  withDaemon((http) => createChatsApi(http, query, (url) => url).setChatTuning(0, chatId, tuning), assertActiveServer);

/**
 * Seed a freshly-created chat with the config chosen while it was still a draft.
 * `adapterId` is set at creation, so only the remaining touched fields are patched.
 */
export async function persistDraftConfig(
  chatId: string,
  config: Partial<Chat>,
  assertActiveServer?: () => void,
): Promise<void> {
  const cfg: ChatConfigPatch = {};
  if (config.model != null) cfg.model = config.model;
  if (config.permissionMode != null) cfg.permissionMode = config.permissionMode;
  if (config.planMode != null) cfg.planMode = config.planMode;
  if (Object.keys(cfg).length > 0) await patchChatConfig(chatId, cfg, assertActiveServer);

  if (config.effort !== undefined) await patchChatEffort(chatId, config.effort ?? null, assertActiveServer);

  const tuning: SessionTuning = {};
  if (config.fast != null) tuning.fast = config.fast;
  if (config.ultracode != null) tuning.ultracode = config.ultracode;
  if (config.adaptiveThinking != null) tuning.adaptiveThinking = config.adaptiveThinking;
  if (Object.keys(tuning).length > 0) await patchChatTuning(chatId, tuning, assertActiveServer);
}
