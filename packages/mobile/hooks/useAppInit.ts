import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { daemonClient } from '../lib/daemon-client';
import { useSandboxStore } from '../store/sandbox';
import { useServersStore } from '../store/servers';
import { keepReadState } from '../lib/read-state';
import { createSessionListReload } from '../lib/session-list-reload';
import { routeEvent } from '../lib/event-router';
import { keepPushRegistered } from '../lib/push-registration';
import { loadInitialData, refreshSettings } from '../lib/switch-server';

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

    daemonClient.connect().catch((err) => {
      console.warn('[useAppInit] connect failed:', err);
    });

    loadInitialData();
    const stopPush = keepPushRegistered();
    const stopReading = keepReadState();

    const unsubConnection = daemonClient.onConnectionChange((connected) => {
      if (connected) {
        loadInitialData();
      } else useSandboxStore.getState().connectionLost();
    });

    const appStateSub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') {
        daemonClient.pause();
        return;
      }
      const { activeId, restartLoss } = useServersStore.getState();
      if (activeId && !daemonClient.connected) restartLoss(activeId);
      daemonClient.wake();
      // A new connection reads them itself.
      if (daemonClient.connected) refreshSettings();
    });

    return () => {
      unsubEvent();
      listReload.dispose();
      unsubConnection();
      stopPush();
      stopReading();
      appStateSub.remove();
      daemonClient.disconnect();
    };
  }, []);
}
