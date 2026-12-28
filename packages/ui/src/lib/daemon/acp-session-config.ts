/**
 * The desktop's session settings over ACP, on the chat's profile connection where its session is
 * active. The connection keeps every active session's list, so a new chat's draft sends only the
 * values that differ from it.
 */
import type { SessionConfigOption, SessionConfigValue } from '@qlan-ro/mainframe-types';
import {
  SESSION_NOT_FOUND,
  applyConfigValues,
  rpcErrorCode,
  type ConfigValues,
} from '@qlan-ro/mainframe-client-core/sessions/session-config';
import { requireOwner, watchOwner } from '@/features/chat/outbox/scope';
import { getChat } from '../api/chats';
import { errorMessage } from '../error-message';
import type { AcpFacadeClient } from './acp-client';
import { getAcpFacadeClient } from './acp-clients';
import { resolveChatCwd } from './acp-sessions';

/** The desktop connection rejects with the raw `{ code, message, data }`; callers show an Error's message. */
function asError(error: unknown): Error {
  if (error instanceof Error) return error;
  return Object.assign(new Error(errorMessage(error)), error as { code?: number; data?: unknown });
}

/** Rejects with an Error; code `-32602` means nothing changed and `message` says why. */
export async function setSessionOption(
  adapterId: string,
  sessionId: string,
  configId: string,
  value: SessionConfigValue,
): Promise<SessionConfigOption[]> {
  try {
    const client = getAcpFacadeClient(adapterId);
    await client.ensureConnected();
    return await client.setConfigOption(sessionId, configId, value);
  } catch (error) {
    throw asError(error);
  }
}

/**
 * Brings a new chat to the values its draft chose. A reconnect since `session/new` leaves the
 * session inactive on the new connection, so it rejoins there with a state-only resume first.
 * Rejects as `setSessionOption` does.
 */
export async function applySetupConfig(
  port: number,
  adapterId: string,
  chatId: string,
  values: ConfigValues,
): Promise<void> {
  const current = watchOwner();
  try {
    await applyOnce(port, adapterId, chatId, values);
  } catch (error) {
    // The connection changed between reading the list and sending a value.
    if (rpcErrorCode(error) !== SESSION_NOT_FOUND) throw asError(error);
    requireOwner(current);
    await applyOnce(port, adapterId, chatId, values).catch((again: unknown) => {
      throw asError(again);
    });
  }
}

async function applyOnce(port: number, adapterId: string, chatId: string, values: ConfigValues): Promise<void> {
  const current = watchOwner();
  const client = getAcpFacadeClient(adapterId);
  await client.ensureConnected();
  requireOwner(current);
  const options = client.config.get(chatId) ?? (await rejoin(port, client, chatId));
  await applyConfigValues(
    (configId, value) => {
      requireOwner(current);
      return client.setConfigOption(chatId, configId, value);
    },
    [...options],
    values,
  );
}

/** No replay and no prompt: the session only becomes active here again, under its current cwd. */
async function rejoin(port: number, client: AcpFacadeClient, chatId: string): Promise<readonly SessionConfigOption[]> {
  const current = watchOwner();
  const chat = await getChat(port, chatId);
  requireOwner(current);
  const cwd = await resolveChatCwd(port, chat);
  requireOwner(current);
  await client.resume({ sessionId: chatId, cwd });
  return client.config.get(chatId) ?? [];
}
