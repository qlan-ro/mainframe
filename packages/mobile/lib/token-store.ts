import * as SecureStore from 'expo-secure-store';
import { create } from 'zustand';

/** Per-server token CRUD, isolated from `store/servers` to avoid a require cycle
 * (servers.ts -> auth.ts -> servers.ts). No dependency on the servers store. */

export const useTokenRevisions = create<Record<string, number>>(() => ({}));

const tokenKey = (serverId: string) => `daemon_token_${serverId}`;

export function getToken(serverId: string): Promise<string | null> {
  return SecureStore.getItemAsync(tokenKey(serverId));
}

export async function setToken(serverId: string, token: string): Promise<void> {
  await SecureStore.setItemAsync(tokenKey(serverId), token);
  advanceRevision(serverId);
}

export async function clearToken(serverId: string): Promise<void> {
  await SecureStore.deleteItemAsync(tokenKey(serverId));
  advanceRevision(serverId);
}

function advanceRevision(serverId: string) {
  useTokenRevisions.setState((revisions) => ({ [serverId]: (revisions[serverId] ?? 0) + 1 }));
}
