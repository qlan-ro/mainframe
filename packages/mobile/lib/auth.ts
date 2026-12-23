import * as SecureStore from 'expo-secure-store';
import { createDeviceAuthApi } from '@qlan-ro/mainframe-client-core/api/device-auth';
import { createHttpClient } from '@qlan-ro/mainframe-client-core/api/http';
import { useServersStore } from '../store/servers';
import { getToken, setToken, clearToken } from './token-store';

const DEVICE_ID_KEY = 'device_id';
const LEGACY_TOKEN_KEY = 'daemon_auth_token';
const LEGACY_URL_KEY = 'daemon_url';

// ── Per-server tokens (re-exported for existing consumers) ─────────────────────
export { getToken, setToken, clearToken };

// ── Global device id (device-scoped, shared across servers) ───────────────────
export function getDeviceId(): Promise<string | null> {
  return SecureStore.getItemAsync(DEVICE_ID_KEY);
}

export function setDeviceId(id: string): Promise<void> {
  return SecureStore.setItemAsync(DEVICE_ID_KEY, id);
}

// ── URL helpers ───────────────────────────────────────────────────────────────
function hostLabel(url: string): string {
  return url.replace(/^\w+:\/\//, '').replace(/[/:].*$/, '') || url;
}

export function normalizeUrl(host: string): string {
  return /^https?:\/\//.test(host) ? host : `https://${host}`;
}

// ── Boot readiness: rehydrate the registry, then migrate legacy single-server ──
function waitForServersHydration(): Promise<void> {
  const { persist } = useServersStore;
  if (persist.hasHydrated()) return Promise.resolve();
  return new Promise((resolve) => {
    const unsub = persist.onFinishHydration(() => {
      unsub();
      resolve();
    });
    if (persist.hasHydrated()) {
      unsub();
      resolve();
    }
  });
}

export async function migrateLegacyAuth(): Promise<void> {
  const store = useServersStore.getState();
  if (store.servers.length > 0) return;

  const [legacyUrl, legacyToken] = await Promise.all([
    SecureStore.getItemAsync(LEGACY_URL_KEY),
    SecureStore.getItemAsync(LEGACY_TOKEN_KEY),
  ]);
  if (!legacyUrl || !legacyToken) return;

  const id = store.addServer({ label: hostLabel(legacyUrl), host: legacyUrl });
  await setToken(id, legacyToken);
  store.setActive(id);

  await SecureStore.deleteItemAsync(LEGACY_URL_KEY);
  await SecureStore.deleteItemAsync(LEGACY_TOKEN_KEY);
}

let readyPromise: Promise<void> | null = null;
export function ensureAuthReady(): Promise<void> {
  if (!readyPromise) {
    readyPromise = (async () => {
      await waitForServersHydration();
      await migrateLegacyAuth();
    })();
  }
  return readyPromise;
}

// ── Active-server facade (consumed by api.ts / daemon-client.ts) ───────────────
export async function getActiveBaseUrl(): Promise<string | null> {
  await ensureAuthReady();
  const { servers, activeId } = useServersStore.getState();
  const s = servers.find((x) => x.id === activeId);
  return s ? normalizeUrl(s.host) : null;
}

export async function getActiveToken(): Promise<string | null> {
  await ensureAuthReady();
  const { activeId } = useServersStore.getState();
  return activeId ? getToken(activeId) : null;
}

export async function getActiveDaemonTarget() {
  await ensureAuthReady();
  const { activeId: serverId, servers } = useServersStore.getState();
  const server = servers.find(({ id }) => id === serverId);
  if (!server) throw new Error('No active server configured');
  return { serverId, label: server.label, baseUrl: normalizeUrl(server.host), token: await getToken(server.id) };
}

// ── Compat shims: welcome.tsx / _layout.tsx / settings still call these ────────
export const getAuthToken = getActiveToken;
export const getDaemonUrl = getActiveBaseUrl;

let pendingPairUrl: string | null = null;

/** URL step of first-run pairing stashes the target; the code step creates the entry. */
export async function setDaemonUrl(url: string): Promise<void> {
  pendingPairUrl = url;
}

export async function setAuthToken(token: string): Promise<void> {
  await ensureAuthReady();
  const store = useServersStore.getState();

  if (pendingPairUrl) {
    const url = pendingPairUrl;
    pendingPairUrl = null;
    const existing = store.servers.find((s) => normalizeUrl(s.host) === normalizeUrl(url));
    const id = existing ? existing.id : store.addServer({ label: hostLabel(url), host: url });
    await setToken(id, token);
    store.setActive(id);
    return;
  }

  if (store.activeId) await setToken(store.activeId, token);
}

/** Removes a paired server and wipes its token, then asks the daemon, best-effort, to stop pushing
 * to this phone; one that cannot be reached keeps pushing until the desktop removes it. */
export async function removePairedServer(serverId: string): Promise<void> {
  const server = useServersStore.getState().servers.find(({ id }) => id === serverId);
  const token = server
    ? await getToken(serverId).catch(() => {
        /* expected: an unreadable keychain still lets the server be removed, without the unregister */
        return null;
      })
    : null;
  useServersStore.getState().removeServer(serverId);
  if (!server || !token) return;
  const http = createHttpClient({ getBaseUrl: () => normalizeUrl(server.host), getToken: () => token }, (url, init) =>
    fetch(url, { ...init, signal: init.signal as AbortSignal | undefined }),
  );
  createDeviceAuthApi(http)
    .unregisterPushToken()
    .catch(() => {
      /* expected: an offline daemon keeps the token until the desktop removes this device */
    });
}

/** "Change URL" / disconnect: drop the active server and wipe its token. Device id stays global. */
export async function clearAuth(): Promise<void> {
  await ensureAuthReady();
  const { activeId } = useServersStore.getState();
  if (activeId) await removePairedServer(activeId);
  await SecureStore.deleteItemAsync(LEGACY_URL_KEY);
  await SecureStore.deleteItemAsync(LEGACY_TOKEN_KEY);
}

// ── Unauthorized event hook (still exported for _layout subscription) ──────────
type UnauthorizedListener = () => void;
const listeners = new Set<UnauthorizedListener>();

export function subscribeUnauthorized(fn: UnauthorizedListener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function emitUnauthorized(): void {
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      /* expected: a listener error must not interrupt siblings */
    }
  }
}
