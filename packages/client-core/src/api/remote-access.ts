import type { Device } from '@qlan-ro/mainframe-types';
import type { createHttpClient } from './http';

export interface TunnelStatus {
  running: boolean;
  url: string | null;
  verified: boolean;
  /** A pairing opened it, and it closes with the pairing unless a device pairs. */
  pairing: boolean;
  /** It didn't open when the worker started, and the worker will try again. */
  waiting: boolean;
}
export interface TunnelSaveOutcome {
  saved: boolean;
  saveError?: string;
}
export interface TunnelStartResult extends TunnelSaveOutcome {
  url: string;
}
/** With `pairing`, nothing is saved and only an address that a pairing opened can be closed. */
export interface TunnelStartOptions {
  token?: string;
  url?: string;
  pairing?: boolean;
}
export interface TunnelStopOptions {
  clearConfig?: boolean;
  pairing?: boolean;
}
export interface TunnelConfig {
  hasToken: boolean;
  url: string | null;
}
export interface PairingResult {
  pairingCode: string;
}

type Http = Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request' | 'requestEmpty'>;

export function createRemoteAccessApi(http: Http) {
  /**
   * Whether the daemon persisted the tunnel config the action changed. A tunnel
   * can start (or stop) while that write fails: running and saved are separate
   * outcomes. An older daemon does not report it; it is taken as saved.
   */

  return { ...tunnelManagement(http), ...deviceManagement(http) };
}

function obj(data: unknown): Record<string, unknown> {
  if (data == null || typeof data !== 'object') throw new Error('remote-access: expected an object response');
  return data as Record<string, unknown>;
}

function saveOutcome(d: Record<string, unknown>): TunnelSaveOutcome {
  const saved = d.saved !== false;
  return saved || typeof d.saveError !== 'string' ? { saved } : { saved, saveError: d.saveError };
}

function tunnelManagement(http: Http) {
  async function getTunnelStatus(port: number): Promise<TunnelStatus> {
    const d = obj(await http.request<unknown>('GET', `${http.apiBase(port)}/api/tunnel/status`));
    if (typeof d.running !== 'boolean' || typeof d.verified !== 'boolean')
      throw new Error('remote-access: bad tunnel status');
    return {
      running: d.running,
      url: (d.url ?? null) as string | null,
      verified: d.verified,
      pairing: d.pairing === true,
      waiting: d.waiting === true,
    };
  }

  async function startTunnel(port: number, config?: TunnelStartOptions): Promise<TunnelStartResult> {
    const d = obj(await http.request<unknown>('POST', `${http.apiBase(port)}/api/tunnel/start`, config ?? {}));
    if (typeof d.url !== 'string') throw new Error('remote-access: bad start result');
    return { url: d.url, ...saveOutcome(d) };
  }

  /**
   * Stop the daemon tunnel. With `clearConfig`, a clear the daemon could not
   * complete rejects, so the caller keeps showing the saved config.
   */
  async function stopTunnel(port: number, opts?: TunnelStopOptions): Promise<TunnelSaveOutcome> {
    const d = await http.request<unknown>('POST', `${http.apiBase(port)}/api/tunnel/stop`, opts ?? {});
    // An older daemon answers with no data at all.
    return d == null ? { saved: true } : saveOutcome(obj(d));
  }

  async function getTunnelConfig(port: number): Promise<TunnelConfig> {
    const d = obj(await http.request<unknown>('GET', `${http.apiBase(port)}/api/tunnel/config`));
    if (typeof d.hasToken !== 'boolean') throw new Error('remote-access: bad tunnel config');
    return { hasToken: d.hasToken, url: (d.url ?? null) as string | null };
  }

  return { getTunnelStatus, startTunnel, stopTunnel, getTunnelConfig };
}

function deviceManagement(http: Http) {
  async function generatePairingCode(port: number): Promise<PairingResult> {
    const d = obj(await http.request<unknown>('POST', `${http.apiBase(port)}/api/auth/pair`, {}));
    if (typeof d.pairingCode !== 'string') throw new Error('remote-access: bad pairing code');
    return { pairingCode: d.pairingCode };
  }

  async function pairingComplete(port: number, code: string): Promise<boolean> {
    const url = `${http.apiBase(port)}/api/auth/pair-status?code=${encodeURIComponent(code)}`;
    const status = obj(await http.request<unknown>('GET', url));
    return status.paired === true;
  }

  async function getDevices(port: number): Promise<Device[]> {
    const data = await http.request<unknown>('GET', `${http.apiBase(port)}/api/auth/devices`);
    if (!Array.isArray(data)) throw new Error('remote-access: bad devices list');
    return data as Device[];
  }

  function removeDevice(port: number, deviceId: string): Promise<void> {
    return http.requestEmpty('DELETE', `${http.apiBase(port)}/api/auth/devices/${deviceId}`);
  }

  return { generatePairingCode, pairingComplete, getDevices, removeDevice };
}
