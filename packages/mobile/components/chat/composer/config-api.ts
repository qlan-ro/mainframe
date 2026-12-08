import { getAuthToken, getDaemonUrl } from '../../../lib/auth';
import type { Chat, EffortLevel } from '@qlan-ro/mainframe-types';
import type { ExecutionMode } from '@qlan-ro/mainframe-types';
import type { SessionTuning } from '@qlan-ro/mainframe-types';

async function patch(path: string, body: unknown, assertActiveServer?: () => void): Promise<void> {
  const url = await getDaemonUrl();
  assertActiveServer?.();
  if (!url) throw new Error('No daemon URL configured');
  const token = await getAuthToken();
  assertActiveServer?.();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(`${url}${path}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify(body),
  });
  assertActiveServer?.();
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

export interface ChatConfigPatch {
  adapterId?: string;
  model?: string;
  permissionMode?: ExecutionMode;
  planMode?: boolean;
}

export const patchChatConfig = (chatId: string, body: ChatConfigPatch, assertActiveServer?: () => void) =>
  patch(`/api/chats/${chatId}/config`, body, assertActiveServer);

export const patchChatEffort = (chatId: string, effort: EffortLevel | null, assertActiveServer?: () => void) =>
  patch(`/api/chats/${chatId}/effort`, { effort }, assertActiveServer);

/** Write ONLY the touched feature field — the daemon resolver owns coercion (e.g. ultracode→xhigh). */
export const patchChatTuning = (chatId: string, tuning: SessionTuning, assertActiveServer?: () => void) =>
  patch(`/api/chats/${chatId}/tuning`, tuning, assertActiveServer);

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
