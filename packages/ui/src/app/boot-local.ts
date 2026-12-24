import { buildLocalTarget } from '../lib/daemon/local-target';
import { setActiveDaemon } from '../lib/daemon/active-daemon';
import { getBootDaemonPort } from '../lib/daemon/boot-preflight';
import { daemonWs } from '../lib/daemon/ws-client';
import { getHost } from '../lib/host';
import { startBootChatPrewarm } from '../features/sessions/runtime/boot-chat-prewarm';

/** Whether the app's own daemon sent this /health answer. Another account's can hold the port. */
export async function isOwnDaemon(health: Response): Promise<boolean> {
  try {
    const { pid } = (await health.clone().json()) as { pid: number };
    return await getHost().daemon.owns(pid);
  } catch (err) {
    console.warn('[boot-local] could not tell whose daemon answered', err);
    return false;
  }
}

export function startLocalHistory(port: number): void {
  const bag = window.__MF_BOOT_PREFLIGHT__;
  if (bag?.port === port && bag.historyStarted) return;
  setActiveDaemon(buildLocalTarget(port));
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
    .then(async (res) => {
      if (!res.ok || !(await isOwnDaemon(res)) || window.__MF_BOOT_PREFLIGHT__ !== bag) return;
      bag.healthOk = true;
      startLocalHistory(port);
    })
    .catch(() => {
      // The connection hook retries when the sidecar starts late.
    });
}
