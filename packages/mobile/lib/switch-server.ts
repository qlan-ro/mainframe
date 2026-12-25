import { daemonClient } from './daemon-client';
import { refreshChatWindow } from './chat-window';
import { removePairedServer } from './auth';
import { getProjects, getAdapters, getGeneralSettings, getProviderSettings } from './api';
import { activeServer, getActiveServerEpoch, isDisconnected, useServersStore } from '../store/servers';
import { workerIdentity } from './worker-projects';
import { useProjectsStore } from '../store/projects';
import { useChatsStore, emptyChatsState } from '../store/chats';
import { newSessionAdapterId, useAdaptersStore } from '../store/adapters';
import { useDraftSessionStore } from '../store/draft-session';
import { useProviderSettingsStore } from '../store/provider-settings';
import { loadProviderInfo, resetProviderInfo } from './provider-info';

const listFailed = () => useChatsStore.setState((s) => ({ chatsLoaded: true, chatsFailed: s.chats.length === 0 }));

/** Reads the settings new sessions start with. The worker does not announce a change to them. */
export function refreshSettings(): void {
  if (isDisconnected(useServersStore.getState().activeId)) return;
  const epoch = getActiveServerEpoch();
  const stillActive = () => getActiveServerEpoch() === epoch;

  getGeneralSettings()
    .then(({ defaultAdapterId }) => {
      if (!stillActive()) return;
      useAdaptersStore.setState({ defaultId: defaultAdapterId });
      useDraftSessionStore.getState().followDefault(newSessionAdapterId());
    })
    .catch((err) => console.warn('[refreshSettings] general settings failed:', err));

  getProviderSettings()
    .then((settings) => {
      if (stillActive()) useProviderSettingsStore.getState().setSettings(settings);
    })
    .catch((err) => console.warn('[refreshSettings] provider settings failed:', err));
}

/** Load projects, chats, and adapters for the active server. A chat's open gate shows through `displayStatus`. */
export function loadInitialData(): void {
  if (isDisconnected(useServersStore.getState().activeId)) {
    useChatsStore.setState({ chatsLoaded: true });
    return;
  }
  const server = activeServer();
  // Tried again after a failure: loading, no longer failed.
  if (useChatsStore.getState().chatsFailed) useChatsStore.setState({ chatsLoaded: false, chatsFailed: false });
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
      console.warn('[loadInitialData] projects/chats failed:', err);
      // A worker switched away from says nothing about the one in use now.
      if (activeServer()?.id === server?.id) listFailed();
    });

  getAdapters()
    .then((adapters) => useAdaptersStore.getState().setAdapters(adapters))
    .catch((err) => console.warn('[loadInitialData] adapters failed:', err));

  refreshSettings();
  loadProviderInfo();
}

/** Hangs up and drops everything the worker in use had listed. */
function leaveServer() {
  daemonClient.disconnect();
  useChatsStore.setState(emptyChatsState());
  useProjectsStore.setState({ projects: [] });
  useAdaptersStore.setState({ adapters: [], defaultId: null });
  useProviderSettingsStore.setState({ settings: {} });
  resetProviderInfo();
}

/** Switch the connected server: teardown, clear stores, reconnect, refetch. Picking a disconnected one connects it. */
export async function switchServer(id: string): Promise<void> {
  const store = useServersStore.getState();
  const target = store.servers.find((s) => s.id === id);
  if (!target) return;

  store.setDisconnected(id, false);
  store.setActive(id);
  store.setStatus(id, 'connecting');

  leaveServer();

  try {
    await daemonClient.connectTo({ id: target.id, host: target.host });
  } catch (error) {
    if (useServersStore.getState().activeId === id) {
      listFailed();
    }
    throw error;
  }
  loadInitialData();
}

/**
 * Unpairs a worker. When it was the one in use, its sessions go with it and the next connected worker takes over.
 * Resolves false when no worker is left.
 */
export async function removeWorker(id: string): Promise<boolean> {
  const active = useServersStore.getState().activeId === id;
  if (active) leaveServer();
  await removePairedServer(id);
  const { servers, disconnected } = useServersStore.getState();
  const next = servers.find((server) => !disconnected.includes(server.id)) ?? servers[0];
  if (active && next) {
    if (disconnected.includes(next.id)) useServersStore.getState().setActive(next.id);
    else await switchServer(next.id).catch(() => {});
  } else if (active) useChatsStore.setState({ chatsLoaded: true });
  return servers.length > 0;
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
