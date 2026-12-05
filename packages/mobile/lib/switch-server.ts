import { daemonClient } from './daemon-client';
import { getProjects, getChats, getAdapters, getProviderSettings } from './api';
import { resetAcpClients } from './acp/clients';
import { disposeChatSessions } from './acp/sessions';
import { useServersStore } from '../store/servers';
import { useProjectsStore } from '../store/projects';
import { useChatsStore, emptyChatsState } from '../store/chats';
import { useAdaptersStore } from '../store/adapters';
import { useProviderSettingsStore } from '../store/provider-settings';
import { loadProviderInfo, resetProviderInfo } from './provider-info';
import { prefetchDaemonSupport } from './daemon-support';
import { useDisclosureStore } from '../store/disclosure';

/** Load projects, their chats, and adapters for the active server. A chat's open gate shows through `displayStatus`. */
export function loadInitialData(): void {
  getProjects()
    .then((projects) => {
      useProjectsStore.getState().setProjects(projects);
      return Promise.all(projects.map((p) => getChats(p.id).catch(() => [])));
    })
    .then((allChats) => {
      useChatsStore.getState().setChats(allChats.flat());
    })
    .catch((err) => {
      useChatsStore.setState({ chatsLoaded: true });
      console.warn('[loadInitialData] projects/chats failed:', err);
    });

  getAdapters()
    .then((adapters) => useAdaptersStore.getState().setAdapters(adapters as never[]))
    .catch((err) => console.warn('[loadInitialData] adapters failed:', err));

  getProviderSettings()
    .then((settings) => useProviderSettingsStore.getState().setSettings(settings))
    .catch((err) => console.warn('[loadInitialData] provider settings failed:', err));

  loadProviderInfo();
  // Learn whether the daemon returns resume early, so the first chat open does not pay for the probe.
  prefetchDaemonSupport();
}

/** Switch the connected server: teardown, clear stores, reconnect, refetch. */
export async function switchServer(id: string): Promise<void> {
  const store = useServersStore.getState();
  const target = store.servers.find((s) => s.id === id);
  if (!target) return;

  store.setActive(id);
  store.setStatus(id, 'connecting');

  daemonClient.disconnect();
  daemonClient.resetSubscriptions();
  disposeChatSessions();
  resetAcpClients();

  useChatsStore.setState(emptyChatsState());
  useProjectsStore.setState({ projects: [], activeProjectId: null });
  useAdaptersStore.setState({ adapters: [] });
  useProviderSettingsStore.setState({ settings: {} });
  resetProviderInfo();
  useDisclosureStore.getState().reset();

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
