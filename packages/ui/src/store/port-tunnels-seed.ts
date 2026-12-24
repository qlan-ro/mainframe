import { inProjectWorkspace } from '@/lib/daemon/workspace';
import { listPortTunnels } from '@/lib/api/tunnel-ports';
import {
  applyPortTunnelSnapshot,
  portTunnelGeneration,
  setPortTunnelSeedError,
  setTunnelDaemonPort,
} from './port-tunnels';

/**
 * How long the seed waits for `GET /api/tunnel/ports` before calling it failed.
 * A hung request would otherwise leave every remote localhost tab pending with
 * no error and no way out.
 */
export const PORT_TUNNEL_SEED_TIMEOUT_MS = 10_000;

let seedGeneration = 0;

function message(err: unknown, timedOut: boolean): string {
  if (timedOut) return `no answer after ${PORT_TUNNEL_SEED_TIMEOUT_MS / 1000} seconds`;
  return err instanceof Error ? err.message : String(err);
}

/**
 * Seed the port tunnels after a (re)connect or switch, so a reload finds the
 * tunnels the daemon still holds. A newer call supersedes an in-flight fetch
 * via `seedGeneration`; a WS transition that lands mid-fetch wins over the
 * snapshot via the store's own generation, which is what keeps a slow REST
 * response from resurrecting a tunnel the user just stopped.
 *
 * A failure is recorded as the store's `seedError` (the URL tab turns it into
 * a Retry), and calling this again is that Retry: it clears the error and
 * refetches without a reconnect.
 */
export function seedPortTunnels(port: number): void {
  const seedGen = ++seedGeneration;
  if (inProjectWorkspace()) {
    setPortTunnelSeedError('Port forwarding is unavailable on a project worker.');
    return;
  }
  const wsGen = portTunnelGeneration();
  setPortTunnelSeedError(null);

  const abort = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    abort.abort();
  }, PORT_TUNNEL_SEED_TIMEOUT_MS);

  listPortTunnels(port, abort.signal)
    .then((list) => {
      if (seedGen !== seedGeneration) return;
      // `daemonPort` is snapshot-only — no WS event carries it, so a stale
      // snapshot is still the best value available for it.
      setTunnelDaemonPort(list.daemonPort, list.httpsOrigins === true);
      if (portTunnelGeneration() !== wsGen) return;
      applyPortTunnelSnapshot(list.tunnels);
    })
    .catch((err: unknown) => {
      console.warn('[port-tunnels] seed failed', err);
      if (seedGen === seedGeneration) setPortTunnelSeedError(message(err, timedOut));
    })
    .finally(() => clearTimeout(timer));
}
