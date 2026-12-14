import { describe, it, expect, vi, beforeEach } from 'vitest';

const secure = new Map<string, string>();
vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn(async (k: string) => (secure.has(k) ? secure.get(k)! : null)),
  setItemAsync: vi.fn(async (k: string, v: string) => void secure.set(k, v)),
  deleteItemAsync: vi.fn(async (k: string) => void secure.delete(k)),
}));
let uuidCounter = 0;
vi.mock('expo-crypto', () => ({ randomUUID: vi.fn(() => `uuid-${++uuidCounter}`) }));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: vi.fn().mockResolvedValue(null), setItem: vi.fn(), removeItem: vi.fn() },
}));

import {
  migrateLegacyAuth,
  getActiveBaseUrl,
  getActiveToken,
  setDaemonUrl,
  setAuthToken,
  clearAuth,
  getToken,
  removePairedServer,
} from '../auth';
import { useServersStore } from '../../store/servers';

const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify({ success: true })));

beforeEach(() => {
  secure.clear();
  uuidCounter = 0;
  useServersStore.setState({ servers: [], activeId: null, status: {} });
  fetchMock.mockClear();
  vi.stubGlobal('fetch', fetchMock);
});

describe('migrateLegacyAuth', () => {
  it('creates one entry from legacy keys, stores its token, and removes legacy keys', async () => {
    secure.set('daemon_url', 'https://studio.mainframe.dev');
    secure.set('daemon_auth_token', 'legacy-tok');

    await migrateLegacyAuth();

    const { servers, activeId } = useServersStore.getState();
    expect(servers).toHaveLength(1);
    expect(servers[0]).toMatchObject({ label: 'studio.mainframe.dev', host: 'https://studio.mainframe.dev' });
    expect(activeId).toBe(servers[0]!.id);
    expect(await getToken(servers[0]!.id)).toBe('legacy-tok');
    expect(secure.has('daemon_url')).toBe(false);
    expect(secure.has('daemon_auth_token')).toBe(false);
  });

  it('is a no-op when the registry already has servers', async () => {
    useServersStore.getState().addServer({ label: 'X', host: 'hx', id: 'x' });
    secure.set('daemon_url', 'https://legacy.dev');
    secure.set('daemon_auth_token', 'legacy-tok');

    await migrateLegacyAuth();

    expect(useServersStore.getState().servers).toHaveLength(1);
    expect(secure.has('daemon_url')).toBe(true);
  });

  it('is a no-op when legacy keys are absent', async () => {
    await migrateLegacyAuth();
    expect(useServersStore.getState().servers).toHaveLength(0);
  });
});

describe('active-server facade', () => {
  it('resolves base url and token from the active server', async () => {
    const id = useServersStore.getState().addServer({ label: 'S', host: 'https://s.dev', id: 's1' });
    useServersStore.getState().setActive(id);
    secure.set('daemon_token_s1', 'tok-s1');

    expect(await getActiveBaseUrl()).toBe('https://s.dev');
    expect(await getActiveToken()).toBe('tok-s1');
  });

  it('prefixes a bare host with https://', async () => {
    const id = useServersStore.getState().addServer({ label: 'S', host: 'bare.host', id: 's2' });
    useServersStore.getState().setActive(id);
    expect(await getActiveBaseUrl()).toBe('https://bare.host');
  });

  it('returns null when no server is active', async () => {
    expect(await getActiveBaseUrl()).toBeNull();
    expect(await getActiveToken()).toBeNull();
  });
});

describe('first-run pairing shims', () => {
  it('setDaemonUrl + setAuthToken create server #1 and activate it', async () => {
    await setDaemonUrl('https://new.server.dev');
    await setAuthToken('fresh-tok');

    const { servers, activeId } = useServersStore.getState();
    expect(servers).toHaveLength(1);
    expect(servers[0]).toMatchObject({ label: 'new.server.dev', host: 'https://new.server.dev' });
    expect(activeId).toBe(servers[0]!.id);
    expect(await getToken(servers[0]!.id)).toBe('fresh-tok');
  });

  it('setAuthToken with no pending url refreshes the active server token', async () => {
    const id = useServersStore.getState().addServer({ label: 'S', host: 'hs', id: 's3' });
    useServersStore.getState().setActive(id);
    await setAuthToken('rotated');
    expect(await getToken('s3')).toBe('rotated');
  });
});

describe('clearAuth', () => {
  it('removes the active server and wipes its token', async () => {
    const id = useServersStore.getState().addServer({ label: 'S', host: 'hs', id: 's4' });
    useServersStore.getState().setActive(id);
    secure.set('daemon_token_s4', 'tok');

    await clearAuth();

    expect(useServersStore.getState().servers).toHaveLength(0);
    expect(useServersStore.getState().activeId).toBeNull();
    expect(secure.has('daemon_token_s4')).toBe(false);
  });
});

describe('removePairedServer', () => {
  it("asks the daemon to forget this phone's push token with the token it is wiping", async () => {
    useServersStore.getState().addServer({ label: 'S', host: 'studio.dev', id: 's5' });
    secure.set('daemon_token_s5', 'tok');

    await removePairedServer('s5');

    expect(useServersStore.getState().servers).toHaveLength(0);
    expect(secure.has('daemon_token_s5')).toBe(false);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://studio.dev/api/auth/register-push');
    expect(init).toMatchObject({ method: 'DELETE', headers: { Authorization: 'Bearer tok' } });
  });

  it('still removes the server when the daemon cannot be reached', async () => {
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    useServersStore.getState().addServer({ label: 'S', host: 'studio.dev', id: 's6' });
    secure.set('daemon_token_s6', 'tok');

    await removePairedServer('s6');

    expect(useServersStore.getState().servers).toHaveLength(0);
    expect(secure.has('daemon_token_s6')).toBe(false);
  });

  it('still removes the server when its token cannot be read', async () => {
    const SecureStore = await import('expo-secure-store');
    vi.mocked(SecureStore.getItemAsync).mockRejectedValueOnce(new Error('keychain locked'));
    useServersStore.getState().addServer({ label: 'S', host: 'studio.dev', id: 's7' });

    await removePairedServer('s7');

    expect(useServersStore.getState().servers).toHaveLength(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
