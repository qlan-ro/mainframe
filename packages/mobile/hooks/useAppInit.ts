import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { daemonClient } from '../lib/daemon-client';
import { createSessionListReload } from '../lib/session-list-reload';
import { routeEvent } from '../lib/event-router';
import { pauseAcpClients, resetAcpClients, wakeAcpClients } from '../lib/acp/clients';
import { loadInitialData } from '../lib/switch-server';
import { useChatsStore } from '../store/chats';

export function useAppInit() {
  const initialized = useRef(false);

  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;
    const listReload = createSessionListReload();
    const unsubEvent = daemonClient.onEvent((event) => {
      routeEvent(event);
      listReload.onEvent(event);
    });

    // Clear stale permissions on cold start
    useChatsStore.getState().clearPendingPermissions();

    daemonClient.connect().catch((err) => {
      console.warn('[useAppInit] connect failed:', err);
    });

    loadInitialData();

    const unsubConnection = daemonClient.onConnectionChange((connected) => {
      if (connected) {
        useChatsStore.getState().clearPendingPermissions();
        loadInitialData();
      }
    });

    const appStateSub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') {
        daemonClient.pause();
        pauseAcpClients();
        return;
      }
      daemonClient.wake();
      wakeAcpClients();
    });

    return () => {
      unsubEvent();
      listReload.dispose();
      unsubConnection();
      appStateSub.remove();
      daemonClient.disconnect();
      resetAcpClients();
    };
  }, []);
}
