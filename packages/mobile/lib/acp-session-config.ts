/**
 * A chat's settings over ACP on a short-lived connection: the state-only resume
 * makes the session active and returns its list, then each change follows it.
 */
import type { AcpFacadeClient } from '@qlan-ro/mainframe-client-core';
import { applyConfigValues, type ConfigValues } from '@qlan-ro/mainframe-client-core/sessions/session-config';
import type { Chat, SessionConfigOption, SessionConfigValue } from '@qlan-ro/mainframe-types';
import { getActiveServerEpoch, useServersStore } from '../store/servers';
import { activateSession, connectFacade } from './acp-session';

type SessionWork<T> = (client: AcpFacadeClient, options: SessionConfigOption[]) => Promise<T>;

function onActiveServer(): () => void {
  const epoch = getActiveServerEpoch();
  return () => {
    if (getActiveServerEpoch() !== epoch) throw new Error('Active server changed');
  };
}

async function withSession<T>(chat: Chat, work: SessionWork<T>, assertActiveServer = onActiveServer()): Promise<T> {
  const serverId = useServersStore.getState().activeId;
  if (!serverId) throw new Error('Pairing required');
  const client = await connectFacade(serverId, chat.adapterId, assertActiveServer);
  try {
    const result = await work(client, await activateSession(client, chat, assertActiveServer));
    assertActiveServer();
    return result;
  } finally {
    client.disconnect();
  }
}

/** One change the user made; the daemon's `-32602` says why it refused one. */
export function setChatOption(chat: Chat, configId: string, value: SessionConfigValue): Promise<SessionConfigOption[]> {
  return withSession(chat, (client) => client.setConfigOption(chat.id, configId, value));
}

/** A new chat's draft settings: only the values that differ from the session's list are sent. */
export async function applyChatSettings(chat: Chat, values: ConfigValues, assertActiveServer?: () => void) {
  if (values.length === 0) return;
  const work: SessionWork<void> = async (client, options) => {
    await applyConfigValues((configId, value) => client.setConfigOption(chat.id, configId, value), options, values);
  };
  await withSession(chat, work, assertActiveServer);
}
