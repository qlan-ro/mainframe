import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render } from '@testing-library/react';
import React from 'react';

vi.mock('expo-crypto', () => ({ randomUUID: vi.fn(() => 'uuid-1') }));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: vi.fn().mockResolvedValue(null), setItem: vi.fn(), removeItem: vi.fn() },
}));
vi.mock('../../lib/token-store', () => ({ clearToken: vi.fn().mockResolvedValue(undefined) }));

import { useServersStore } from '../../store/servers';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSeedServers, MV_DAEMONS_SEED } from '../fixtures';

function SeedProbe() {
  useSeedServers();
  return null;
}

beforeEach(() => {
  useServersStore.setState({ servers: [], activeId: null, status: {} });
  vi.mocked(AsyncStorage.setItem).mockClear();
});

describe('useSeedServers', () => {
  it('seeds the store with the gallery fixtures while mounted', () => {
    const realId = useServersStore.getState().addServer({ label: 'Real', host: 'real.dev' });
    useServersStore.getState().setActive(realId);

    render(<SeedProbe />);

    const { servers, activeId } = useServersStore.getState();
    expect(servers.map((s) => s.id)).toEqual(MV_DAEMONS_SEED.map((d) => d.id));
    expect(activeId).toBe(MV_DAEMONS_SEED[0]!.id);
  });

  it('never persists the fixture data, even if a write fires while mounted', () => {
    const realId = useServersStore.getState().addServer({ label: 'Real', host: 'real.dev' });
    useServersStore.getState().setActive(realId);
    vi.mocked(AsyncStorage.setItem).mockClear();

    render(<SeedProbe />);
    // A write during the seeded window (e.g. a status update) must not leak fixture data to disk.
    useServersStore.getState().setStatus('beast', 'connected');

    const lastCall = vi.mocked(AsyncStorage.setItem).mock.calls.at(-1)!;
    const persisted = JSON.parse(lastCall[1] as string);
    expect(persisted.state.servers.map((s: { id: string }) => s.id)).toEqual([realId]);
    expect(persisted.state.activeId).toBe(realId);
  });

  it('restores the real state and resumes normal persistence on unmount', () => {
    const realId = useServersStore.getState().addServer({ label: 'Real', host: 'real.dev' });
    useServersStore.getState().setActive(realId);

    const { unmount } = render(<SeedProbe />);
    unmount();

    const { servers, activeId } = useServersStore.getState();
    expect(servers.map((s) => s.id)).toEqual([realId]);
    expect(activeId).toBe(realId);

    vi.mocked(AsyncStorage.setItem).mockClear();
    useServersStore.getState().setStatus(realId, 'connected');
    const lastCall = vi.mocked(AsyncStorage.setItem).mock.calls.at(-1)!;
    const persisted = JSON.parse(lastCall[1] as string);
    expect(persisted.state.servers.map((s: { id: string }) => s.id)).toEqual([realId]);
  });
});
