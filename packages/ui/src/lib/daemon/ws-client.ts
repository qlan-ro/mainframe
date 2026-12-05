import { DaemonWsClient as CoreClient } from '@qlan-ro/mainframe-client-core/side-band/ws-client';
import { subscribeActiveDaemon } from './active-daemon';
import { browserEndpoint } from './browser-endpoint';

export class DaemonWsClient extends CoreClient {
  constructor() {
    super(browserEndpoint, {
      subscribeTarget: subscribeActiveDaemon,
      isSeededTarget(baseUrl) {
        try {
          return new URL(baseUrl).port !== '0';
        } catch {
          return false;
        }
      },
      schedule(callback, delayMs) {
        const timer = setTimeout(callback, delayMs);
        return () => clearTimeout(timer);
      },
      warn(message, detail) {
        if (detail === undefined) console.warn(message);
        else console.warn(message, detail);
      },
    });
  }
}

export const daemonWs = new DaemonWsClient();
