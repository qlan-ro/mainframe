/**
 * The desktop's session settings over ACP, on the chat's profile connection where its session is
 * active. A new chat's list from `session/new` is held until its draft's settings are applied,
 * so only the values that differ are sent.
 */
import type { SessionConfigOption, SessionConfigValue } from '@qlan-ro/mainframe-types';
import { applyConfigValues, type ConfigValues } from '@qlan-ro/mainframe-client-core/sessions/session-config';
import { getAcpFacadeClient } from './acp-clients';

const setupLists = new Map<string, SessionConfigOption[]>();

export function rememberSetupConfig(sessionId: string, options: SessionConfigOption[]): void {
  setupLists.set(sessionId, options);
}

/** Rejects with the daemon's `RpcError`; `-32602` means nothing changed and `message` says why. */
export async function setSessionOption(
  adapterId: string,
  sessionId: string,
  configId: string,
  value: SessionConfigValue,
): Promise<SessionConfigOption[]> {
  const client = getAcpFacadeClient(adapterId);
  await client.ensureConnected();
  const options = await client.setConfigOption(sessionId, configId, value);
  if (setupLists.has(sessionId)) setupLists.set(sessionId, options);
  return options;
}

/** Brings a new chat to the values its draft chose; a retry starts from the last list it heard. */
export async function applySetupConfig(adapterId: string, sessionId: string, values: ConfigValues): Promise<void> {
  const options = setupLists.get(sessionId);
  if (options === undefined) throw new Error(`No session settings are known for chat ${sessionId}`);
  await applyConfigValues(
    (configId, value) => setSessionOption(adapterId, sessionId, configId, value),
    options,
    values,
  );
  setupLists.delete(sessionId);
}
