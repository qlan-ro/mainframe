import type { ClientEvent, DaemonEvent } from '@qlan-ro/mainframe-types';
import type { DaemonWsClient } from '../../../../lib/daemon/ws-client';

export interface FakeWs {
  fakeClient: DaemonWsClient;
  sentEvents: ClientEvent[];
  pushEvent: (event: DaemonEvent) => void;
  connectionListeners: Array<() => void>;
}

export function makeFakeWs(options: { connected?: boolean } = {}): FakeWs {
  const sentEvents: ClientEvent[] = [];
  const connectionListeners: Array<() => void> = [];
  let capturedHandler: ((event: DaemonEvent) => void) | null = null;

  const fakeClient: DaemonWsClient = {
    get connected() {
      return options.connected ?? true;
    },
    send(event: ClientEvent) {
      sentEvents.push(event);
    },
    onEvent(handler: (event: DaemonEvent) => void) {
      capturedHandler = handler;
      return () => {
        capturedHandler = null;
      };
    },
    subscribe: () => {},
    unsubscribe: () => {},
    subscribeConnection(listener: () => void) {
      connectionListeners.push(listener);
      return () => {
        const i = connectionListeners.indexOf(listener);
        if (i >= 0) connectionListeners.splice(i, 1);
      };
    },
    setPort: () => {},
    connect: () => {},
    disconnect: () => {},
  } as unknown as DaemonWsClient;

  return {
    fakeClient,
    sentEvents,
    connectionListeners,
    pushEvent(event: DaemonEvent) {
      if (!capturedHandler) throw new Error('onEvent handler not yet registered — call subscribeLive() first');
      capturedHandler(event);
    },
  };
}
