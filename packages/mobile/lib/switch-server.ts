import { daemonClient } from './daemon-client';
import { refreshChatWindow } from './chat-window';
import { getProjects, getAdapters, getProviderSettings } from './api';
import { activeServer, isDisconnected, useServersStore } from '../store/servers';
import { workerIdentity } from './worker-projects';
import { useProjectsStore } from '../store/projects';
import { useChatsStore, emptyChatsState } from '../store/chats';
import { useAdaptersStore } from '../store/adapters';
import { useProviderSettingsStore } from '../store/provider-settings';
import { loadProviderInfo, resetProviderInfo } from './provider-info';

/** Load projects, chats, and adapters for the active server. A chat's open gate shows through `displayStatus`. */
export function loadInitialData(): void {
  if (isDisconnected(useServersStore.getState().activeId)) {
    useChatsStore.setState({ chatsLoaded: true });
    return;
  }
  const server = activeServer();
  // A push names its worker by the id this keeps.
  if (server)
    workerIdentity(server, new AbortController().signal).catch((err) =>
      console.warn('[loadInitialData] worker identity failed:', err),
    );

  getProjects()
    .then((projects) => {
      useProjectsStore.getState().setProjects(projects);
      return refreshChatWindow();
    })
    .catch((err) => {
      useChatsStore.setState({ chatsLoaded: true });
      console.warn('[loadInitialData] projects/chats failed:', err);
    });

  getAdapters()
    .then((adapters) => useAdaptersStore.getState().setAdapters(adapters))
    .catch((err) => console.warn('[loadInitialData] adapters failed:', err));

  getProviderSettings()
    .then((settings) => useProviderSettingsStore.getState().setSettings(settings))
    .catch((err) => console.warn('[loadInitialData] provider settings failed:', err));

  loadProviderInfo();
}

/** Switch the connected server: teardown, clear stores, reconnect, refetch. Picking a disconnected one connects it. */
export async function switchServer(id: string): Promise<void> {
  const store = useServersStore.getState();
  const target = store.servers.find((s) => s.id === id);
  if (!target) return;

  store.setDisconnected(id, false);
  store.setActive(id);
  store.setStatus(id, 'connecting');

  daemonClient.disconnect();

  useChatsStore.setState(emptyChatsState());
  useProjectsStore.setState({ projects: [] });
  useAdaptersStore.setState({ adapters: [] });
  useProviderSettingsStore.setState({ settings: {} });
  resetProviderInfo();

  try {
    await daemonClient.connectTo({ id: target.id, host: target.host });
  } catch (error) {
    if (useServersStore.getState().activeId === id) {
      useChatsStore.setState({ chatsLoaded: true });
    }
    throw error;
  }
  loadInitialData();
}

/** Stops using a worker on this phone without unpairing it. */
export function disconnectWorker(id: string): void {
  useServersStore.getState().setDisconnected(id, true);
  if (useServersStore.getState().activeId === id) daemonClient.disconnect();
}

export function connectWorker(id: string): void {
  useServersStore.getState().setDisconnected(id, false);
  if (useServersStore.getState().activeId === id) void daemonClient.connect().catch(() => {});
}
