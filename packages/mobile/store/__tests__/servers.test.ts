import { describe, it, expect, vi, beforeEach } from 'vitest';

let uuidCounter = 0;
vi.mock('expo-crypto', () => ({ randomUUID: vi.fn(() => `uuid-${++uuidCounter}`) }));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: vi.fn().mockResolvedValue(null), setItem: vi.fn(), removeItem: vi.fn() },
}));
vi.mock('../../lib/token-store', () => ({ clearToken: vi.fn().mockResolvedValue(undefined) }));

import { useServersStore, purgeFixtureServers, setServersSeedGuard } from '../servers';
import { clearToken } from '../../lib/token-store';
import AsyncStorage from '@react-native-async-storage/async-storage';

const reset = () => useServersStore.setState({ servers: [], activeId: null, status: {} });

beforeEach(() => {
  uuidCounter = 0;
  reset();
  vi.mocked(clearToken).mockClear();
});

describe('servers store', () => {
  it('adds a server with a generated id and pairedAt', () => {
    const id = useServersStore.getState().addServer({ label: 'Studio', host: 'https://tunnel.example.com' });
    const { servers } = useServersStore.getState();
    expect(id).toBe('uuid-1');
    expect(servers).toHaveLength(1);
    expect(servers[0]).toMatchObject({ id: 'uuid-1', label: 'Studio', host: 'https://tunnel.example.com' });
    expect(typeof servers[0]!.pairedAt).toBe('number');
  });

  it('honours an explicit id when provided', () => {
    const id = useServersStore.getState().addServer({ label: 'S', host: 'h', id: 'fixed' });
    expect(id).toBe('fixed');
  });

  it('renames a server without touching others', () => {
    const a = useServersStore.getState().addServer({ label: 'A', host: 'ha' });
    const b = useServersStore.getState().addServer({ label: 'B', host: 'hb' });
    useServersStore.getState().renameServer(a, 'Renamed');
    const { servers } = useServersStore.getState();
    expect(servers.find((s) => s.id === a)!.label).toBe('Renamed');
    expect(servers.find((s) => s.id === b)!.label).toBe('B');
  });

  it('removes a server, wipes its token, and clears activeId when it was active', () => {
    const id = useServersStore.getState().addServer({ label: 'A', host: 'ha' });
    useServersStore.getState().setActive(id);
    useServersStore.getState().setStatus(id, 'connected');
    useServersStore.getState().removeServer(id);

    expect(clearToken).toHaveBeenCalledWith(id);
    const state = useServersStore.getState();
    expect(state.servers).toHaveLength(0);
    expect(state.activeId).toBeNull();
    expect(state.status[id]).toBeUndefined();
  });

  it('keeps activeId when removing a non-active server', () => {
    const a = useServersStore.getState().addServer({ label: 'A', host: 'ha' });
    const b = useServersStore.getState().addServer({ label: 'B', host: 'hb' });
    useServersStore.getState().setActive(a);
    useServersStore.getState().removeServer(b);
    expect(useServersStore.getState().activeId).toBe(a);
  });

  it('tracks per-server status', () => {
    const id = useServersStore.getState().addServer({ label: 'A', host: 'ha' });
    useServersStore.getState().setStatus(id, 'needs-repair');
    expect(useServersStore.getState().status[id]).toBe('needs-repair');
  });
});

describe('purgeFixtureServers', () => {
  it('drops known fixture ids and keeps real servers', () => {
    const state = {
      servers: [
        { id: 'beast', label: 'Beast', host: 'x', pairedAt: 0 },
        { id: 'hel1', label: 'Hetzner', host: 'x', pairedAt: 0 },
        { id: 'oldbox', label: 'Old laptop', host: 'x', pairedAt: 0 },
        { id: 'studio', label: 'Studio', host: 'x', pairedAt: 0 },
        { id: 'real-uuid', label: 'daemon.example.com', host: 'x', pairedAt: 0 },
      ],
      activeId: 'real-uuid',
    };

    const purged = purgeFixtureServers(state);

    expect(purged).not.toBeNull();
    expect(purged!.servers.map((s) => s.id)).toEqual(['studio', 'real-uuid']);
    expect(purged!.activeId).toBe('real-uuid');
  });

  it('clears activeId only when it points at a purged fixture id', () => {
    const state = {
      servers: [{ id: 'beast', label: 'Beast', host: 'x', pairedAt: 0 }],
      activeId: 'beast',
    };

    const purged = purgeFixtureServers(state);

    expect(purged!.servers).toEqual([]);
    expect(purged!.activeId).toBeNull();
  });

  it('never purges by label — only the exact fixture ids', () => {
    const state = {
      servers: [{ id: 'real-uuid', label: 'Studio', host: 'real.host', pairedAt: 0 }],
      activeId: 'real-uuid',
    };

    const purged = purgeFixtureServers(state);

    expect(purged).toBeNull();
  });

  it('returns null when no fixture ids are present (no-op)', () => {
    const state = {
      servers: [{ id: 'real-uuid', label: 'Real', host: 'x', pairedAt: 0 }],
      activeId: 'real-uuid',
    };

    expect(purgeFixtureServers(state)).toBeNull();
  });
});

describe('seed guard (gallery fixture persistence isolation)', () => {
  beforeEach(() => {
    vi.mocked(AsyncStorage.setItem).mockClear();
    setServersSeedGuard(null);
  });

  it('persists the captured real snapshot instead of live fixture state while the guard is active', () => {
    const realId = useServersStore.getState().addServer({ label: 'Real', host: 'real.dev' });
    const realSnapshot = { servers: useServersStore.getState().servers, activeId: realId };

    setServersSeedGuard(realSnapshot);
    useServersStore.setState({
      servers: [{ id: 'beast', label: 'Beast', host: 'fake', pairedAt: 0 }],
      activeId: 'beast',
    });

    const lastCall = vi.mocked(AsyncStorage.setItem).mock.calls.at(-1)!;
    const persisted = JSON.parse(lastCall[1] as string);
    expect(persisted.state.servers.map((s: { id: string }) => s.id)).toEqual([realId]);
    expect(persisted.state.activeId).toBe(realId);
  });

  it('resumes persisting live state once the guard is cleared', () => {
    const realId = useServersStore.getState().addServer({ label: 'Real', host: 'real.dev' });
    setServersSeedGuard({ servers: useServersStore.getState().servers, activeId: realId });
    useServersStore.setState({ activeId: null }); // in-memory change made while guarded

    setServersSeedGuard(null);
    useServersStore.getState().setStatus(realId, 'connected');

    const lastCall = vi.mocked(AsyncStorage.setItem).mock.calls.at(-1)!;
    const persisted = JSON.parse(lastCall[1] as string);
    expect(persisted.state.activeId).toBeNull();
  });
});
