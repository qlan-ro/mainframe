import { setActiveDaemon } from '../lib/daemon/active-daemon';
import { getBootDaemonPort } from '../lib/daemon/boot-preflight';
import { daemonWs } from '../lib/daemon/ws-client';
import { startBootChatPrewarm } from '../features/sessions/runtime/boot-chat-prewarm';

export function startLocalHistory(port: number): void {
  const bag = window.__MF_BOOT_PREFLIGHT__;
  if (bag?.port === port && bag.historyStarted) return;
  setActiveDaemon({ id: 'local', kind: 'local', label: 'Local', baseUrl: `http://127.0.0.1:${port}`, token: null });
  if (bag?.port === port) {
    daemonWs.setPort(port);
    daemonWs.connect();
  }
  startBootChatPrewarm(port);
  if (bag?.port === port) bag.historyStarted = true;
}

export function prewarmBeforeMount(): void {
  const port = getBootDaemonPort();
  const bag = window.__MF_BOOT_PREFLIGHT__;
  if (port == null || bag?.port !== port) return;
  const health = bag.fetches[`GET http://127.0.0.1:${port}/health`];
  if (!health) return;
  void health.promise
    .then((res) => {
      if (res.ok && window.__MF_BOOT_PREFLIGHT__ === bag) startLocalHistory(port);
    })
    .catch(() => {
      // The connection hook retries when the sidecar starts late.
    });
}
