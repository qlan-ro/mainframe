/**
 * store/port-tunnels.ts — per-port quick tunnels behind the localhost chips
 * (#279). Seeded from GET /api/tunnel/ports and kept fresh by the single
 * `tunnel:status` subscriber installed at the app root.
 *
 * Keyed by port, so every chip for the same port renders the same entry — the
 * shared-port coherence the spec asks for costs nothing here. An absent key
 * means no tunnel. `daemonPort` comes from the same snapshot because the client
 * cannot infer it: a remote daemon is reached through a portless tunnel URL.
 *
 * The `daemon`-labelled tunnel and `preview:*` entries ride the same WS event;
 * they are filtered out by label and stay owned by `use-tunnel-status.ts`.
 */
import { useMemo } from 'react';
import { create } from 'zustand';
import type { DaemonEvent, OriginScheme, PortTunnelInfo } from '@qlan-ro/mainframe-types';
import { parsePortTunnelLabel } from '@qlan-ro/mainframe-types';
import { daemonWs } from '@/lib/daemon/ws-client';
import { mfToast } from '@/lib/toast';

export interface PortTunnelEntry {
  state: 'starting' | 'ready' | 'error';
  url?: string;
  error?: string;
  /** True once cloudflared's edge DNS resolves the hostname — a `ready` tunnel can 404 until then. */
  dnsVerified?: boolean;
  /**
   * The daemon's DNS check ran out of time without resolving the hostname.
   * The tunnel may still work, but the client offers a recheck, and only a
   * check that resolves sets `dnsVerified` (#438).
   */
  dnsTimedOut?: boolean;
  /** How the tunnel reaches its dev server, when the daemon said (#438). */
  scheme?: OriginScheme;
  /**
   * Set only when a client `.catch` wrote this `error`; its absence means the
   * daemon did. Only a daemon-sourced error is evidence about what the daemon
   * holds, so a URL tab's tunnel claim moves on an unmarked error and ignores a
   * marked one (#281 D10/AC12).
   */
  errorOrigin?: 'client';
}

export interface PortTunnelListEntry extends PortTunnelEntry {
  port: number;
}

interface PortTunnelsState {
  byPort: Record<number, PortTunnelEntry>;
  daemonPort: number | null;
  /**
   * Why the last `GET /api/tunnel/ports` failed, or `null`. Until a seed lands,
   * `daemonPort` stays `null` and a remote localhost tab cannot even decide
   * whether its port may be tunnelled — this is what lets it say so and offer
   * a Retry instead of waiting forever.
   */
  seedError: string | null;
  /** The daemon honours an HTTPS origin (from the same snapshot as `daemonPort`). */
  httpsOrigins: boolean;
  /**
   * Bumped on every live transition. The seed captures it before its fetch and
   * discards a snapshot that a WS event has since overtaken.
   */
  generation: number;
}

export const usePortTunnelsStore = create<PortTunnelsState>(() => ({
  byPort: {},
  daemonPort: null,
  seedError: null,
  httpsOrigins: false,
  generation: 0,
}));

/**
 * How a tunnel reaches its dev server. One that names no scheme came from a
 * daemon that predates HTTPS origins, which only ever tunnels plain HTTP, so
 * it is never reused for an HTTPS address (#438).
 */
export function tunnelScheme(entry: PortTunnelEntry): OriginScheme {
  return entry.scheme ?? 'http';
}

/** The tunnel entry for a port, or `undefined` when there is none. */
export function usePortTunnel(port: number): PortTunnelEntry | undefined {
  return usePortTunnelsStore((s) => s.byPort[port]);
}

/** Whether the daemon can tunnel an HTTPS dev server without downgrading it. */
export function useTunnelHttpsOrigins(): boolean {
  return usePortTunnelsStore((s) => s.httpsOrigins);
}

/** Every known tunnel, port-ascending. */
export function usePortTunnelList(): PortTunnelListEntry[] {
  const byPort = usePortTunnelsStore((s) => s.byPort);
  return useMemo(
    () =>
      Object.entries(byPort)
        .map(([port, entry]) => ({ port: Number(port), ...entry }))
        .sort((a, b) => a.port - b.port),
    [byPort],
  );
}

/** The daemon's own port as the daemon reported it, or `null` before the seed lands. */
export function useTunnelDaemonPort(): number | null {
  return usePortTunnelsStore((s) => s.daemonPort);
}

export function portTunnelGeneration(): number {
  return usePortTunnelsStore.getState().generation;
}

function setEntry(port: number, entry: PortTunnelEntry): void {
  usePortTunnelsStore.setState((s) => ({
    byPort: { ...s.byPort, [port]: entry },
    generation: s.generation + 1,
  }));
}

function clearEntry(port: number): void {
  usePortTunnelsStore.setState((s) => {
    if (!(port in s.byPort)) return s;
    const byPort = { ...s.byPort };
    delete byPort[port];
    return { byPort, generation: s.generation + 1 };
  });
}

/**
 * Clear a non-live entry so a Retry action starts from `pending` instead of
 * replaying the same failure. Never touches a `ready` entry — a live tunnel
 * only clears via the daemon's own `stopped` event. Returns whether it
 * actually cleared anything.
 */
export function clearPortTunnelEntry(port: number): boolean {
  const entry = usePortTunnelsStore.getState().byPort[port];
  if (!entry || entry.state === 'ready') return false;
  clearEntry(port);
  return true;
}

const TOAST_DEDUPE_MS = 1000;
const lastToastAt = new Map<number, number>();

/**
 * The one place a port tunnel goes to `error` — both the WS `error` state and a
 * rejected start POST come through here, so a failure that arrives on both
 * paths still raises a single toast.
 *
 * A tunnel that is already `ready` is never downgraded: cloudflared re-emits
 * errors for a live tunnel (a transient edge reconnect), and taking a working
 * URL away from the user over one is worse than saying nothing.
 *
 * `origin` defaults to `'daemon'`, so **any new client-side `.catch` caller must
 * pass `'client'` explicitly**: a client error that silently claims daemon
 * origin revokes a URL tab's live tunnel claim and leaks cloudflared (#281 D10).
 */
export function reportPortTunnelError(port: number, message: string, origin: 'daemon' | 'client' = 'daemon'): void {
  if (usePortTunnelsStore.getState().byPort[port]?.state === 'ready') {
    console.warn(`[port-tunnels] ignoring an error for the live tunnel on port ${port}: ${message}`);
    return;
  }

  setEntry(
    port,
    origin === 'client'
      ? { state: 'error', error: message, errorOrigin: 'client' }
      : { state: 'error', error: message },
  );

  const now = Date.now();
  const last = lastToastAt.get(port);
  if (last !== undefined && now - last < TOAST_DEDUPE_MS) return;
  lastToastAt.set(port, now);
  mfToast.error(`Couldn’t tunnel port ${port}`, { description: message });
}

/** Apply one daemon event. Non-tunnel events and other labels are ignored. */
export function applyPortTunnelEvent(event: DaemonEvent): void {
  if (event.type !== 'tunnel:status') return;
  const port = parsePortTunnelLabel(event.label);
  if (port === null) return;

  const prior = usePortTunnelsStore.getState().byPort[port];
  const scheme = event.scheme ?? prior?.scheme;
  const withScheme = (entry: PortTunnelEntry): PortTunnelEntry => (scheme !== undefined ? { ...entry, scheme } : entry);
  switch (event.state) {
    case 'starting':
      setEntry(port, withScheme({ state: 'starting' }));
      break;
    case 'ready': {
      const url = event.url ?? prior?.url;
      // Never downgrade: a late duplicate `ready` must not un-verify a tunnel.
      const dnsVerified = prior?.dnsVerified ?? false;
      setEntry(
        port,
        withScheme(url !== undefined ? { state: 'ready', url, dnsVerified } : { state: 'ready', dnsVerified }),
      );
      break;
    }
    case 'dns_verified': {
      // A check that outlived its tunnel must not overwrite the replacement (#438).
      if (isAboutAnotherTunnel(prior, event.url)) return;
      // A timed-out check says `false` and is never taken for verified; an
      // event that lacks the field is read by its state's name.
      const url = event.url ?? prior?.url;
      setEntry(port, withScheme(dnsChecked(url, event.dnsVerified !== false)));
      break;
    }
    case 'error':
      reportPortTunnelError(port, event.error ?? 'Tunnel failed to start');
      break;
    case 'stopped':
      clearEntry(port);
      break;
  }
}

/**
 * A DNS outcome for `url` says nothing about an entry naming another tunnel. A
 * URL-less entry takes it: the daemon lists a tunnel as `starting`, without a
 * URL, until its check ends, so a seed can land after the tunnel's `ready`.
 */
function isAboutAnotherTunnel(prior: PortTunnelEntry | undefined, url: string | undefined): boolean {
  return prior?.url !== undefined && url !== undefined && prior.url !== url;
}

/** A `ready` entry whose DNS check finished, resolved or not. */
function dnsChecked(url: string | undefined, resolved: boolean): PortTunnelEntry {
  const entry: PortTunnelEntry = resolved
    ? { state: 'ready', dnsVerified: true }
    : { state: 'ready', dnsVerified: false, dnsTimedOut: true };
  return url !== undefined ? { ...entry, url } : entry;
}

/**
 * Apply a DNS recheck's reply to a still-ready tunnel, in case the daemon's
 * broadcast of it is missed. The reply is about the tunnel at `url`; a port
 * whose tunnel has since been replaced keeps its own state (#438).
 */
export function applyPortTunnelDnsCheck(port: number, url: string, resolved: boolean): void {
  const prior = usePortTunnelsStore.getState().byPort[port];
  if (prior?.state !== 'ready' || prior.url !== url) return;
  const entry = dnsChecked(prior.url, resolved);
  setEntry(port, prior.scheme !== undefined ? { ...entry, scheme: prior.scheme } : entry);
}

/**
 * Replace the live entries with a REST snapshot. Does not touch `generation`.
 * A snapshot reports a `ready` tunnel only once its DNS check has finished, so
 * its `dnsVerified` is that check's outcome — the seed can't observe the
 * `starting`→`ready` transition the WS stream does.
 */
export function applyPortTunnelSnapshot(tunnels: PortTunnelInfo[]): void {
  const byPort: Record<number, PortTunnelEntry> = {};
  for (const t of tunnels) {
    let entry: PortTunnelEntry;
    if (t.state === 'ready') {
      // A ready tunnel's DNS check has run. An older daemon does not report its
      // outcome; it is assumed verified, as before.
      entry = dnsChecked(t.url, t.dnsVerified ?? true);
    } else {
      entry = t.url !== undefined ? { state: t.state, url: t.url } : { state: t.state };
    }
    byPort[t.port] = t.scheme !== undefined ? { ...entry, scheme: t.scheme } : entry;
  }
  usePortTunnelsStore.setState({ byPort });
}

export function setTunnelDaemonPort(daemonPort: number, httpsOrigins = false): void {
  usePortTunnelsStore.setState({ daemonPort, httpsOrigins, seedError: null });
}

/** Record (or, with `null`, clear) why the tunnel-list seed failed. */
export function setPortTunnelSeedError(seedError: string | null): void {
  usePortTunnelsStore.setState({ seedError });
}

/** Why the tunnel-list seed failed, or `null` when it has not. */
export function usePortTunnelSeedError(): string | null {
  return usePortTunnelsStore((s) => s.seedError);
}

/** Hard clear — reserved for a genuine daemon SWITCH (disposeDaemonSession). */
export function resetPortTunnels(): void {
  lastToastAt.clear();
  usePortTunnelsStore.setState((s) => ({
    byPort: {},
    daemonPort: null,
    seedError: null,
    generation: s.generation + 1,
  }));
}

/** Register the single always-on `tunnel:status` subscriber. Mount once at the app root. */
export function installPortTunnelSubscriber(): () => void {
  return daemonWs.onEvent(applyPortTunnelEvent);
}
