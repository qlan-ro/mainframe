import { beforeEach, expect, it, vi } from 'vitest';
import { useChatsStore, emptyChatsState } from '../store/chats';
import { useServersStore } from '../store/servers';
import { daemonClient } from './daemon-client';
import { getProjects } from './api';
import { loadInitialData, switchServer } from './switch-server';

vi.mock('expo-crypto', () => ({}));
vi.mock('./token-store', () => ({}));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async () => null, setItem: async () => {} },
}));

vi.mock('./api', () => ({
  getProjects: vi.fn(),
  getChats: vi.fn(),
  getAdapters: async () => [],
  getProviderSettings: async () => ({}),
  getGeneralSettings: async () => ({ defaultAdapterId: null }),
}));
vi.mock('./worker-projects', () => ({ workerIdentity: vi.fn(async () => 'w1') }));
vi.mock('./daemon-client', () => ({
  daemonClient: { disconnect: vi.fn(), connectTo: vi.fn() },
}));
vi.mock('./auth', () => ({ removePairedServer: vi.fn() }));
vi.mock('./provider-info', () => ({ loadProviderInfo: vi.fn(), resetProviderInfo: vi.fn() }));
vi.mock('./daemon-support', () => ({ prefetchDaemonSupport: vi.fn() }));

beforeEach(() => {
  vi.clearAllMocks();
  useChatsStore.setState(emptyChatsState());
});

it('marks even an empty chat result as loaded', () => {
  useChatsStore.getState().setChats([]);
  expect(useChatsStore.getState().chatsLoaded).toBe(true);
});

it('finishes loading when the projects request fails', async () => {
  vi.mocked(getProjects).mockRejectedValueOnce(new Error('offline'));
  loadInitialData();
  await vi.waitFor(() => expect(useChatsStore.getState().chatsLoaded).toBe(true));
  expect(useChatsStore.getState().chatsFailed).toBe(true);

  useChatsStore.getState().setChats([]);
  expect(useChatsStore.getState().chatsFailed).toBe(false);
});

it('resets loading on switch and clears it when connection setup throws', async () => {
  useChatsStore.getState().setChats([]);
  useServersStore.setState({
    servers: [{ id: 'target', label: 'Target', host: 'http://localhost', pairedAt: 0 }],
  });
  vi.mocked(daemonClient.connectTo).mockRejectedValueOnce(new Error('offline'));
  const switching = switchServer('target');
  expect(useChatsStore.getState().chatsLoaded).toBe(false);
  await expect(switching).rejects.toThrow('offline');
  expect(useChatsStore.getState().chatsLoaded).toBe(true);
  expect(getProjects).not.toHaveBeenCalled();
});
