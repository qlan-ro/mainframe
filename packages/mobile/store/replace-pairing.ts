import * as Crypto from 'expo-crypto';
import { clearToken, setToken } from '../lib/token-store';
import { useServersStore, type Server } from './servers';
import { useSessionScope } from './session-scope';
import { moveWorkerDrafts } from './composer-drafts';

// Keep in-flight requests to the old address on their own keychain entry.
export async function replacePairing(server: Server, host: string, token: string) {
  const id = Crypto.randomUUID();
  await setToken(id, token);
  const current = useServersStore.getState().servers.find((item) => item.id === server.id);
  if (!current || current.host !== server.host) {
    await clearToken(id);
    throw new Error('The saved worker changed. Open it again.');
  }
  moveWorkerDrafts(server.id, id);
  useSessionScope.setState(({ scopes }) => {
    const { [server.id]: scope, ...rest } = scopes;
    return scope ? { scopes: { ...rest, [id]: scope } } : {};
  });
  const replacement: Server = { id, host, label: current.label, pairedAt: Date.now() };
  useServersStore.setState((s) => {
    const status = { ...s.status };
    delete status[server.id];
    return {
      servers: s.servers.map((item) => (item.id === server.id ? replacement : item)),
      activeId: s.activeId === server.id ? id : s.activeId,
      disconnected: s.disconnected.filter((item) => item !== server.id),
      status,
    };
  });
  void clearToken(server.id).catch(() => {});
  return id;
}
