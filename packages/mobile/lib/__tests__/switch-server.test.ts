import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Chat, Project } from '@qlan-ro/mainframe-types';

vi.mock('../worker-projects', () => ({ workerIdentity: vi.fn(async () => 'w1') }));
vi.mock('../daemon-client', () => ({
  daemonClient: {
    disconnect: vi.fn(),
    connectTo: vi.fn().mockResolvedValue(undefined),
  },
}));
vi.mock('../api', () => ({
  getProjects: vi.fn().mockResolvedValue([]),
  getChats: vi.fn().mockResolvedValue([]),
  getAdapters: vi.fn().mockResolvedValue([]),
  getProviderSettings: vi.fn().mockResolvedValue({}),
  getGeneralSettings: vi.fn().mockResolvedValue({ defaultAdapterId: null }),
  getProviderCliStatuses: vi.fn().mockResolvedValue([]),
  getProviderQuota: vi.fn().mockResolvedValue(null),
}));
vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn().mockResolvedValue(null),
  setItemAsync: vi.fn(),
  deleteItemAsync: vi.fn(),
}));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: vi.fn().mockResolvedValue(null), setItem: vi.fn(), removeItem: vi.fn() },
}));
vi.mock('expo-crypto', () => ({ randomUUID: vi.fn(() => 'uuid') }));

import { disconnectWorker, loadInitialData, refreshSettings, removeWorker, switchServer } from '../switch-server';
import { daemonClient } from '../daemon-client';
import { getAdapters, getGeneralSettings, getProjects, getProviderSettings } from '../api';
import { workerIdentity } from '../worker-projects';
import { useServersStore } from '../../store/servers';
import { useProjectsStore } from '../../store/projects';
import { useChatsStore } from '../../store/chats';
import { newSessionAdapterId, useAdaptersStore } from '../../store/adapters';
import { useProviderSettingsStore } from '../../store/provider-settings';
import { useDraftSessionStore } from '../../store/draft-session';
import { useQuotaStore } from '../../store/quota';
import { useCliUpdateStore } from '../../store/cli-update';

beforeEach(() => {
  vi.clearAllMocks();
  useServersStore.setState({
    servers: [{ id: 's2', label: 'Target', host: 'https://t.dev', pairedAt: 0 }],
    activeId: 's1',
    status: {},
    disconnected: [],
  });
  useProjectsStore.setState({ projects: [{ id: 'p1' } as Project] });
  useChatsStore.setState({
    chats: [{ id: 'c1' } as Chat],
    processes: new Map(),
  });
  useAdaptersStore.setState({ adapters: [{ id: 'claude', name: 'Claude' }], defaultId: null });
  useProviderSettingsStore.setState({ settings: {} });
  useQuotaStore.setState({ byId: { claude: { status: 'ok', modelWindows: [], observedAt: 1 } } });
  useCliUpdateStore.setState({
    byId: {
      claude: {
        adapterId: 'claude',
        updateAvailable: false,
        installMethod: 'npm',
        updateCommand: '',
        canUpdate: true,
        checkFailed: false,
      },
    },
  });
});

describe('switchServer', () => {
  it('activates the target, tears down, clears stores, reconnects, and refetches', async () => {
    await switchServer('s2');

    const servers = useServersStore.getState();
    expect(servers.activeId).toBe('s2');
    expect(servers.status.s2).toBe('connecting');

    expect(daemonClient.disconnect).toHaveBeenCalledTimes(1);
    expect(daemonClient.connectTo).toHaveBeenCalledWith({ id: 's2', host: 'https://t.dev' });

    expect(useProjectsStore.getState().projects).toHaveLength(0);
    expect(useChatsStore.getState().chats).toHaveLength(0);
    expect(useAdaptersStore.getState().adapters).toHaveLength(0);
    expect(useQuotaStore.getState().byId).toEqual({});
    expect(useCliUpdateStore.getState().byId).toEqual({});
  });

  it('is a no-op for an unknown server id', async () => {
    await switchServer('missing');
    expect(daemonClient.connectTo).not.toHaveBeenCalled();
    expect(useServersStore.getState().activeId).toBe('s1');
  });
});

describe('the provider a new session starts on', () => {
  const adapters = [
    { id: 'claude', name: 'Claude', installed: false },
    { id: 'codex', name: 'Codex', installed: true },
    { id: 'agy', name: 'Antigravity', installed: true },
  ];

  it.each([
    { name: 'the first one installed on the worker', defaultAdapterId: null, expected: 'codex' },
    { name: 'the default set on the worker', defaultAdapterId: 'agy', expected: 'agy' },
  ])('is $name', async ({ defaultAdapterId, expected }) => {
    vi.mocked(getAdapters).mockResolvedValueOnce(adapters as never);
    vi.mocked(getGeneralSettings).mockResolvedValueOnce({ defaultAdapterId } as never);
    await switchServer('s2');
    await vi.waitFor(() => expect(newSessionAdapterId()).toBe(expected));
  });
});

describe('removeWorker', () => {
  const other = { id: 's3', label: 'Other', host: 'https://o.dev', pairedAt: 0 };

  it('drops the sessions of the worker in use and goes on with the next connected one', async () => {
    useServersStore.setState((s) => ({ servers: [...s.servers, other], activeId: 's2' }));
    await expect(removeWorker('s2')).resolves.toBe(true);
    expect(daemonClient.disconnect).toHaveBeenCalled();
    expect(useChatsStore.getState().chats).toHaveLength(0);
    expect(useServersStore.getState()).toMatchObject({ servers: [other], activeId: 's3' });
    expect(daemonClient.connectTo).toHaveBeenCalledWith({ id: 's3', host: 'https://o.dev' });
  });

  it('leaves the worker in use alone when another one is removed, and says when none is left', async () => {
    useServersStore.setState((s) => ({ servers: [...s.servers, other], activeId: 's2' }));
    await removeWorker('s3');
    expect(useChatsStore.getState().chats).toHaveLength(1);
    expect(daemonClient.disconnect).not.toHaveBeenCalled();
    await expect(removeWorker('s2')).resolves.toBe(false);
    expect(useChatsStore.getState().chats).toHaveLength(0);
  });
});

describe('disconnectWorker', () => {
  it('stops using the active worker, keeps it paired and connects it again when picked', async () => {
    useServersStore.setState({ activeId: 's2' });
    disconnectWorker('s2');
    expect(daemonClient.disconnect).toHaveBeenCalledOnce();
    loadInitialData();
    expect(getProjects).not.toHaveBeenCalled();
    expect(useServersStore.getState().servers).toHaveLength(1);

    await switchServer('s2');
    expect(useServersStore.getState().disconnected).toEqual([]);
    expect(getProjects).toHaveBeenCalled();
    expect(workerIdentity).toHaveBeenCalledWith(expect.objectContaining({ id: 's2' }), expect.anything());
  });
});

describe('refreshSettings', () => {
  it('stores nothing a worker answers after another one took its place', async () => {
    vi.mocked(getGeneralSettings).mockResolvedValueOnce({ defaultAdapterId: 'agy' } as never);
    vi.mocked(getProviderSettings).mockResolvedValueOnce({ agy: { defaultMode: 'yolo' } });
    refreshSettings();
    useServersStore.setState({ activeId: 's2' });
    await new Promise((resolve) => setTimeout(resolve));
    expect(useAdaptersStore.getState().defaultId).toBeNull();
    expect(useProviderSettingsStore.getState().settings).toEqual({});
  });

  it.each([
    ['moves an untouched draft to the changed default provider', {}, 'agy'],
    ['leaves a draft with a choice on its provider', { planMode: true }, 'claude'],
  ])('%s', async (_name, choice, adapterId) => {
    useAdaptersStore.setState({ defaultId: 'claude' });
    useDraftSessionStore.getState().init('p1', 'claude');
    useDraftSessionStore.getState().update(choice);
    vi.mocked(getGeneralSettings).mockResolvedValueOnce({ defaultAdapterId: 'agy' } as never);
    refreshSettings();
    await vi.waitFor(() => expect(useAdaptersStore.getState().defaultId).toBe('agy'));
    expect(useDraftSessionStore.getState().config).toEqual({ adapterId, ...choice });
  });
});
