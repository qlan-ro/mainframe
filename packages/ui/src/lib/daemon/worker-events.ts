/** One worker's event stream while another worker is the active one. It never reconnects: whoever opened it decides when to try again. */
import { DaemonWsClient } from '@qlan-ro/mainframe-client-core/side-band/ws-client';
import type { DaemonEvent } from '@qlan-ro/mainframe-types';
import { defaultSocketFactory } from './acp-client-defaults';

interface Handlers {
  /** Nothing sent before this reached here. */
  onOpen: () => void;
  onEvent: (event: DaemonEvent) => void;
  /** An open stream ended without being closed from here. */
  onLost: () => void;
}

export interface WorkerEvents {
  readonly connected: boolean;
  close: () => void;
}

export function openWorkerEvents(
  { baseUrl, token }: { baseUrl: string; token: string | null },
  { onOpen, onEvent, onLost }: Handlers,
): WorkerEvents {
  const client = new DaemonWsClient(
    { getBaseUrl: () => baseUrl, getToken: () => token, createSocket: defaultSocketFactory },
    {
      subscribeTarget: () => () => undefined,
      isSeededTarget: () => true,
      schedule: () => () => undefined,
      warn: (message, detail) => console.warn(message, detail),
    },
  );
  let wasConnected = false;
  const close = () => {
    wasConnected = false;
    client.disconnect();
  };
  client.onEvent(onEvent);
  client.subscribeConnection(() => {
    if (client.connected && !wasConnected) {
      wasConnected = true;
      onOpen();
    } else if (!client.connected && wasConnected) {
      close();
      onLost();
    }
  });
  client.setPort(0);
  client.connect();
  return {
    close,
    get connected() {
      return client.connected;
    },
  };
}
