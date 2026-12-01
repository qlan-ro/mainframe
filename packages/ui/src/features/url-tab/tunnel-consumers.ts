/**
 * Module-level tunnel-ownership registry for URL tabs (#281, D10, AC12).
 *
 * Wraps the pure `url-tunnel-ownership` reducers with the side effect a
 * release needs: telling the daemon this tab's consumer left. The daemon
 * stops the tunnel only when no consumer on any client holds it (#438). A
 * daemon that predates consumers answers 404; for it this client falls back to
 * stopping the ports only its own departing owners held.
 */
import { releasePortTunnel, stopPortTunnel } from '@/lib/api/tunnel-ports';
import { ApiRequestError } from '@/lib/api/http';
import { clearStoredClaims, dropStoredClaims } from './tunnel-claim-registry';
import { tunnelConsumerId } from './tunnel-consumer-id';
import {
  addConsumer,
  clearConsumers,
  emptyConsumerState,
  releaseConsumers,
  type ConsumerChange,
  type ConsumerRecord,
} from './url-tunnel-ownership';

let state = emptyConsumerState;

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function legacyStop(port: number, daemonHttpPort: number): void {
  stopPortTunnel(daemonHttpPort, port).catch((err: unknown) => {
    console.warn(`[url-tab] failed to stop the tunnel on port ${port}`, message(err));
  });
}

function isLegacyDaemon(err: unknown): boolean {
  return err instanceof ApiRequestError && err.status === 404;
}

function applyRelease({ released, stop }: ConsumerChange): void {
  for (const { tabId, port, daemonHttpPort } of released) {
    releasePortTunnel(daemonHttpPort, port, tunnelConsumerId(tabId)).catch((err: unknown) => {
      if (!isLegacyDaemon(err)) {
        console.warn(`[url-tab] failed to release the tunnel on port ${port}`, message(err));
        return;
      }
      if (stop.some((s) => s.port === port && s.daemonHttpPort === daemonHttpPort)) legacyStop(port, daemonHttpPort);
    });
  }
}

/**
 * A tab's start for `port` succeeded. If the tab let go of the port before
 * the start reached the daemon (it closed, or moved to another address), the
 * close's release found nothing to release and the start then claimed the
 * tunnel for a tab that is gone. Release that claim, unless the tab holds the
 * port again. A daemon that predates consumers kept no claim to release.
 */
export function settleLateTunnelClaim(tabId: string, port: number, daemonHttpPort: number): void {
  const held = state.byTab[tabId];
  if (held !== undefined && held.port === port && held.daemonHttpPort === daemonHttpPort) return;
  releasePortTunnel(daemonHttpPort, port, tunnelConsumerId(tabId)).catch((err: unknown) => {
    if (!isLegacyDaemon(err)) console.warn(`[url-tab] failed to release a late claim on port ${port}`, message(err));
  });
}

/**
 * Register (or re-register) a URL tab's claim on a tunnelled port. Idempotent
 * per tab id. Retargeting to a different port releases the old one first
 * (stopping it if this tab owned it and no other consumer remains).
 */
export function registerUrlTunnelConsumer(tabId: string, rec: ConsumerRecord): void {
  const change = addConsumer(state, tabId, rec);
  state = change.next;
  applyRelease(change);
}

/** Release the given tabs' consumers; the daemon stops a port nobody else holds. */
export function releaseUrlTunnelConsumers(tabIds: string[]): void {
  const change = releaseConsumers(state, tabIds);
  state = change.next;
  dropStoredClaims(tabIds);
  applyRelease(change);
}

/** Daemon-switch cleanup: drop the registry without stopping anything (wrong-daemon risk). */
export function clearUrlTunnelConsumers(): void {
  state = clearConsumers(state);
  clearStoredClaims();
}
