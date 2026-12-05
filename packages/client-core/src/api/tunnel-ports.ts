/**
 * Per-port quick tunnels for the localhost chips (#279).
 *
 * Separate from `remote-access.ts`, which owns the single `daemon`-labelled
 * tunnel and its persisted config; these are ephemeral and per-chat.
 */
import type {
  PortTunnelInfo,
  PortTunnelReleaseResult,
  PortTunnelStartRequest,
  PortTunnelsList,
  PortTunnelVerifyResult,
} from '@qlan-ro/mainframe-types';
import type { createHttpClient } from './http';
import type { ClientAbortSignal } from './http-port';

type Http = Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request' | 'requestEmpty'>;

export function createTunnelPortsApi(http: Http) {
  return { ...portTunnelLifecycle(http), ...portTunnelQueries(http) };
}

function obj(data: unknown): Record<string, unknown> {
  if (data == null || typeof data !== 'object') throw new Error('tunnel-ports: expected an object response');
  return data as Record<string, unknown>;
}

function parseInfo(entry: unknown): PortTunnelInfo | null {
  if (entry == null || typeof entry !== 'object') return null;
  const e = entry as Record<string, unknown>;
  if (typeof e['port'] !== 'number') return null;
  const state = e['state'] === 'ready' ? 'ready' : 'starting';
  const url = typeof e['url'] === 'string' ? e['url'] : undefined;
  const info: PortTunnelInfo = url !== undefined ? { port: e['port'], state, url } : { port: e['port'], state };
  if (e['scheme'] === 'http' || e['scheme'] === 'https') info.scheme = e['scheme'];
  if (typeof e['dnsVerified'] === 'boolean' || e['dnsVerified'] === null) info.dnsVerified = e['dnsVerified'];
  return info;
}

function portTunnelLifecycle(http: Http) {
  async function startPortTunnel(port: number, body: PortTunnelStartRequest): Promise<{ url: string }> {
    const d = obj(await http.request<unknown>('POST', `${http.apiBase(port)}/api/tunnel/ports/start`, body));
    if (typeof d['url'] !== 'string') throw new Error('tunnel-ports: bad start result');
    return { url: d['url'] };
  }

  function stopPortTunnel(port: number, portNum: number): Promise<void> {
    return http.requestEmpty('POST', `${http.apiBase(port)}/api/tunnel/ports/stop`, { port: portNum });
  }

  /**
   * One consumer stops showing `portNum`; the daemon stops the tunnel only when
   * no other consumer holds it. A daemon that predates consumers answers 404
   * (an `ApiRequestError` with `status === 404`).
   */
  async function releasePortTunnel(
    port: number,
    portNum: number,
    consumerId: string,
  ): Promise<PortTunnelReleaseResult> {
    const d = obj(
      await http.request<unknown>('POST', `${http.apiBase(port)}/api/tunnel/ports/release`, {
        port: portNum,
        consumerId,
      }),
    );
    return { released: d['released'] === true, stopped: d['stopped'] === true };
  }

  return { startPortTunnel, stopPortTunnel, releasePortTunnel };
}

function portTunnelQueries(http: Http) {
  /**
   * Re-check a ready tunnel's DNS after a timed-out check. The daemon also
   * broadcasts the outcome, which is what the store applies.
   */
  async function verifyPortTunnelDns(port: number, portNum: number): Promise<PortTunnelVerifyResult> {
    const d = obj(
      await http.request<unknown>('POST', `${http.apiBase(port)}/api/tunnel/ports/verify`, { port: portNum }),
    );
    if (typeof d['dnsVerified'] !== 'boolean') throw new Error('tunnel-ports: bad verify result');
    return typeof d['url'] === 'string'
      ? { dnsVerified: d['dnsVerified'], url: d['url'] }
      : { dnsVerified: d['dnsVerified'] };
  }

  async function listPortTunnels(port: number, signal?: ClientAbortSignal): Promise<PortTunnelsList> {
    const d = obj(await http.request<unknown>('GET', `${http.apiBase(port)}/api/tunnel/ports`, undefined, signal));
    if (typeof d['daemonPort'] !== 'number') throw new Error('tunnel-ports: bad tunnel list');
    const raw = Array.isArray(d['tunnels']) ? d['tunnels'] : [];
    const tunnels = raw.map(parseInfo).filter((t): t is PortTunnelInfo => t !== null);
    return { tunnels, daemonPort: d['daemonPort'], httpsOrigins: d['httpsOrigins'] === true };
  }

  return { verifyPortTunnelDns, listPortTunnels };
}
