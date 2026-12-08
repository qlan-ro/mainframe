import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { daemonClient } from '../lib/daemon-client';
import { createSessionListReload } from '../lib/session-list-reload';
import { routeEvent } from '../lib/event-router';
import { loadInitialData } from '../lib/switch-server';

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

    const unsubConnection = daemonClient.onConnectionChange((connected) => {
      if (connected) {
        loadInitialData();
      }
    });

    const appStateSub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') {
        daemonClient.pause();
        return;
      }
      daemonClient.wake();
    });

    return () => {
      unsubEvent();
      listReload.dispose();
      unsubConnection();
      appStateSub.remove();
      daemonClient.disconnect();
    };
  }, []);
}
