import { useCallback, useEffect, useState } from 'react';
import { getProjects } from '../../lib/api';
import { refreshChatWindow } from '../../lib/chat-window';
import { useChatsStore } from '../../store/chats';
import { useProjectsStore } from '../../store/projects';
import { useServersStore } from '../../store/servers';
import { showToast } from '../../store/toast';

const PAGE = 100;
const EVERYTHING = 2147483647;

/** Reads the projects and the sessions again. A failure keeps what is on screen and says so. */
export function useSessionRefresh() {
  const [refreshing, setRefreshing] = useState(false);
  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      useProjectsStore.getState().setProjects(await getProjects());
      await refreshChatWindow();
      return true;
    } catch {
      showToast('Couldn’t refresh sessions');
      return false;
    } finally {
      setRefreshing(false);
    }
  }, []);
  const loadOlder = useCallback(async () => {
    const { limit } = useChatsStore.getState();
    useChatsStore.setState({ limit: limit + PAGE });
    // The button stays for another try only while the list is as long as the limit.
    if (!(await refresh()) && useChatsStore.getState().limit === limit + PAGE) useChatsStore.setState({ limit });
  }, [refresh]);
  return { refreshing, refresh, loadOlder };
}

/** While a search is on, the whole list is loaded, not its first page. True until it is there. */
export function useWholeList(searching: boolean, serverId: string) {
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!searching) return;
    let current = true;
    const previous = useChatsStore.getState().limit;
    useChatsStore.setState({ limit: EVERYTHING });
    setLoading(true);
    refreshChatWindow()
      .catch(() => {
        if (current) showToast('Couldn’t search older sessions');
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
      setLoading(false);
      if ((useServersStore.getState().activeId ?? '') !== serverId) return;
      useChatsStore.setState({ limit: previous });
      void refreshChatWindow().catch(() => {});
    };
  }, [searching, serverId]);
  return loading;
}
