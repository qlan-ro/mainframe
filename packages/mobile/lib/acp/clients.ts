/**
 * Shared `AcpFacadeClient` registry — one connection per (server, adapter
 * profile) pair, multiplexing every chat of that adapter on that server.
 * Keyed on the active server id read at resolve time, so a server switch is
 * never satisfied by the old server's socket; `switchServer` also hard-clears
 * the registry.
 */
import { getActiveBaseUrl, getActiveToken } from '../auth';
import { daemonClient } from '../daemon-client';
import { useServersStore } from '../../store/servers';
import { AcpFacadeClient } from './facade-client';

const clients = new Map<string, AcpFacadeClient>();

async function resolveFacadeUrl(profile: string): Promise<string> {
  const base = await getActiveBaseUrl();
  if (!base) throw new Error('[acp] no active server configured');
  const token = await getActiveToken();
  const url = `${base.replace(/^http/, 'ws')}/acp/${encodeURIComponent(profile)}`;
  return token ? `${url}?token=${encodeURIComponent(token)}` : url;
}

function clientKey(profile: string): string {
  return `${useServersStore.getState().activeId ?? 'none'}:${profile}`;
}

export function getAcpClient(profile: string): AcpFacadeClient {
  const key = clientKey(profile);
  const existing = clients.get(key);
  if (existing) return existing;
  const client = new AcpFacadeClient(profile, {
    resolveUrl: () => resolveFacadeUrl(profile),
    onAuthRejected: () => daemonClient.markAuthRejected(),
  });
  clients.set(key, client);
  return client;
}

/** Drops every cached client (disconnecting each) — on every server switch, and by tests. */
export function resetAcpClients(): void {
  for (const client of clients.values()) client.disconnect();
  clients.clear();
}

export function pauseAcpClients(): void {
  for (const client of clients.values()) client.pause();
}

/** App returned to the foreground: check each cached client for a stale connection. */
export function wakeAcpClients(): void {
  for (const client of clients.values()) client.wake();
}
