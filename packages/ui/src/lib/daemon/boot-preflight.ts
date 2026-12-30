import type { ClientSocket } from '@qlan-ro/mainframe-client-core';
import { adaptAcpSocket, adaptSideBandSocket, type PreflightSocketRecord } from './boot-preflight-sockets';

interface PreflightFetchEntry {
  promise: Promise<Response>;
  failed: boolean;
}

interface BootPreflightBag {
  port: number;
  healthOk?: boolean;
  historyStarted?: boolean;
  acpClaimed?: boolean;
  fetches: Record<string, PreflightFetchEntry>;
  sockets: Record<string, PreflightSocketRecord>;
}

declare global {
  interface Window {
    __MAINFRAME_BOOT_PORT__?: number;
    __MF_BOOT_PREFLIGHT__?: BootPreflightBag;
  }
}

/** Local loopback port injected at document start by the Tauri shell, if present. */
export function getBootDaemonPort(): number | null {
  if (typeof window === 'undefined') return null;
  const port = window.__MAINFRAME_BOOT_PORT__;
  return typeof port === 'number' && port > 0 && port <= 65535 ? port : null;
}

/** True when the app's own daemon already answered the pre-bundle /health on the given local port. */
export function isBootHealthReady(port: number | null): boolean {
  if (typeof window === 'undefined' || port == null) return false;
  const bag = window.__MF_BOOT_PREFLIGHT__;
  return bag?.port === port && bag.healthOk === true;
}

/** Drops everything the preflight got from a daemon that is not the app's own. */
export function discardBootPreflight(): void {
  const bag = window.__MF_BOOT_PREFLIGHT__;
  if (!bag) return;
  delete window.__MF_BOOT_PREFLIGHT__;
  bag.acpClaimed = true;
  for (const { ws } of Object.values(bag.sockets)) ws.close();
}

/** One-shot consume of a matching pre-bundle HTTP fetch; falls back to null on failure or mismatch. */
export function consumeBootFetch(url: string, init?: RequestInit): Promise<Response> | null {
  if (typeof window === 'undefined') return null;
  const bag = window.__MF_BOOT_PREFLIGHT__;
  if (!bag) return null;
  const method = (init?.method ?? 'GET').toUpperCase();
  if (init?.body != null || (init?.headers != null && Object.keys(init.headers as object).length > 0)) return null;
  const key = `${method} ${url}`;
  const entry = bag.fetches[key];
  if (!entry) return null;
  delete bag.fetches[key];
  if (entry.failed) return null;
  return entry.promise;
}

/** One-shot adoption of a pre-opened boot WebSocket matching `url`. */
export function consumeBootSocket(url: string): ClientSocket | null {
  if (typeof window === 'undefined') return null;
  const bag = window.__MF_BOOT_PREFLIGHT__;
  if (!bag) return null;
  // The controller can open its socket before the preflight copy of the chat response parses.
  if (url.startsWith(`ws://127.0.0.1:${bag.port}/acp/`)) bag.acpClaimed = true;
  const rec = bag.sockets[url];
  if (!rec) return null;
  delete bag.sockets[url];
  if (rec.closed || rec.errored) return null;
  rec.adopted = true;
  return rec.kind === 'sideband' ? adaptSideBandSocket(rec) : adaptAcpSocket(rec);
}
