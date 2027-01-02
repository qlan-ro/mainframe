import { useState, useEffect, useCallback, useRef } from 'react';
import { daemonWs } from '../../../../lib/daemon/ws-client';
import { getTunnelStatus, startTunnel, stopTunnel } from '../../../../lib/api/remote-access';
import type {
  TunnelSaveOutcome,
  TunnelStartOptions,
  TunnelStatus,
  TunnelStopOptions,
} from '../../../../lib/api/remote-access';

/**
 * UI states derived from the daemon's tunnel:status events and the initial
 * REST snapshot. "ready" means the tunnel is actually reachable (DNS verified),
 * not just that cloudflared registered the connection.
 */
export type TunnelUiState = 'idle' | 'waiting' | 'starting' | 'verifying' | 'ready' | 'unreachable' | 'error';

/**
 * What a start or stop did. `ok` says whether the action itself happened;
 * `saved` whether the daemon also persisted the config it changed (#438).
 */
export type TunnelActionResult = ({ ok: true; url?: string } & TunnelSaveOutcome) | { ok: false; error: string };

export interface UseTunnelStatusResult {
  state: TunnelUiState;
  url: string | null;
  errorMsg: string | null;
  loading: boolean;
  /** The daemon's first answer never came; the other fields say nothing about the tunnel. */
  loadFailed: boolean;
  reload: () => Promise<void>;
  togglingAction: 'start' | 'stop' | null;
  running: boolean;
  /** Running, or about to be tried again, for the paired devices and not only for a pairing that is open now. */
  kept: boolean;
  verified: boolean;
  refresh: () => Promise<boolean>;
  start: (opts?: TunnelStartOptions) => Promise<TunnelActionResult>;
  stop: (opts?: TunnelStopOptions) => Promise<TunnelActionResult>;
  retryVerify: () => Promise<void>;
}

/**
 * Maps a REST snapshot to the corresponding UI state.
 * Called on mount (initial seed) and after start()/retryVerify() to converge
 * with daemon state after a possible missed WS broadcast.
 */
function deriveStateFromSnapshot(status: TunnelStatus): { uiState: TunnelUiState; url: string | null } {
  if (!status.running) return { uiState: status.waiting ? 'waiting' : 'idle', url: null };
  if (status.verified) return { uiState: 'ready', url: status.url };
  if (status.url) return { uiState: 'unreachable', url: status.url };
  return { uiState: 'starting', url: null };
}

/**
 * Subscribes to daemon `tunnel:status` WS events (filtered to the 'daemon'
 * label) and derives the UI state from the 5-state daemon protocol.
 * Takes `port` to call the port-first API clients.
 */
export function useTunnelStatus(port: number): UseTunnelStatusResult {
  const [state, setState] = useState<TunnelUiState>('idle');
  const [url, setUrl] = useState<string | null>(null);
  const [pairing, setPairing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [togglingAction, setTogglingAction] = useState<'start' | 'stop' | null>(null);
  // Monotonic generation counter: incremented on every WS transition and on
  // start()/stop() so that a stale REST snapshot from a pending refresh() is
  // discarded when a newer WS event already advanced the state.
  const genRef = useRef(0);
  const stops = useRef(0);

  const waiting = state === 'waiting';
  const running = state !== 'idle' && state !== 'error' && !waiting;
  const verified = state === 'ready';

  /** False when the daemon did not answer and no event told the state meanwhile. */
  const refresh = useCallback(async (): Promise<boolean> => {
    const capturedGen = genRef.current;
    try {
      const status = await getTunnelStatus(port);
      // If a WS event (or start/stop) advanced the generation while we were
      // awaiting the REST call, the snapshot is stale — discard it.
      if (genRef.current !== capturedGen) return true;
      const { uiState, url: derivedUrl } = deriveStateFromSnapshot(status);
      setUrl(derivedUrl);
      setState(uiState);
      setPairing(status.pairing);
      return true;
    } catch (err) {
      console.warn('[settings/use-tunnel-status] failed to get tunnel status', err);
      return genRef.current !== capturedGen;
    }
  }, [port]);

  /** After a failure: the daemon may be about to try again by itself. */
  const findWaiting = useCallback(async () => {
    const capturedGen = genRef.current;
    const status = await getTunnelStatus(port).catch(() => null);
    if (status?.waiting && genRef.current === capturedGen) setState('waiting');
  }, [port]);

  const reload = useCallback(async () => {
    setLoading(true);
    const answered = await refresh();
    setLoadFailed(!answered);
    setLoading(false);
  }, [refresh]);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    return daemonWs.onEvent((event) => {
      if (typeof event !== 'object' || event === null) return;
      const e = event as Record<string, unknown>;
      if (e['type'] !== 'tunnel:status') return;
      if (e['label'] !== 'daemon') return;
      genRef.current += 1;
      setLoading(false);
      setLoadFailed(false);
      applyWsEvent(e, setState, setUrl, setErrorMsg);
      // The event doesn't say what the tunnel is for, and another window may have opened it.
      if (e['state'] === 'ready')
        getTunnelStatus(port).then(
          (status) => setPairing(status.pairing),
          () => undefined,
        );
      if (e['state'] === 'error') void findWaiting();
    });
  }, [port, findWaiting]);

  const start = useCallback(
    async (opts?: TunnelStartOptions): Promise<TunnelActionResult> => {
      setTogglingAction('start');
      genRef.current += 1;
      const stopped = stops.current;
      try {
        setState('starting');
        setPairing(opts?.pairing === true);
        setErrorMsg(null);
        const result = await startTunnel(port, opts);
        setUrl(result.url);
        // Refresh after the HTTP call resolves to converge on daemon state in
        // case a WS broadcast was missed while the socket was briefly disconnected.
        await refresh();
        return { ok: true, ...result };
      } catch (err) {
        console.warn('[settings/use-tunnel-status] tunnel start failed', err);
        const error = err instanceof Error ? err.message : String(err);
        if (stops.current === stopped) {
          setErrorMsg(error);
          setState('error');
          void findWaiting();
        }
        return { ok: false, error };
      } finally {
        // A stop can begin before the start it ends has answered.
        setTogglingAction((action) => (action === 'start' ? null : action));
      }
    },
    [port, refresh, findWaiting],
  );

  const stop = useCallback(
    async (opts?: TunnelStopOptions): Promise<TunnelActionResult> => {
      setTogglingAction('stop');
      genRef.current += 1;
      stops.current += 1;
      try {
        const outcome = await stopTunnel(port, opts);
        setErrorMsg(null);
        if (opts?.pairing) {
          await refresh();
        } else {
          setState('idle');
          setUrl(null);
        }
        return { ok: true, ...outcome };
      } catch (err) {
        console.warn('[settings/use-tunnel-status] tunnel stop failed', err);
        const error = err instanceof Error ? err.message : String(err);
        setErrorMsg(error);
        // The daemon may have stopped the tunnel before the part that failed
        // (a clear); read back what is actually running.
        await refresh();
        return { ok: false, error };
      } finally {
        setTogglingAction((action) => (action === 'stop' ? null : action));
      }
    },
    [port, refresh],
  );

  const retryVerify = useCallback(async () => {
    setState('verifying');
    await refresh();
  }, [refresh]);

  return {
    state,
    url,
    errorMsg,
    loading,
    loadFailed,
    reload,
    togglingAction,
    running,
    kept: waiting || (running && !pairing),
    verified,
    refresh,
    start,
    stop,
    retryVerify,
  };
}

/** Applies a single WS tunnel:status event payload to the React state setters. */
function applyWsEvent(
  e: Record<string, unknown>,
  setState: (s: TunnelUiState) => void,
  setUrl: (u: string | null) => void,
  setErrorMsg: (m: string | null) => void,
): void {
  switch (e['state']) {
    case 'starting':
      setState('starting');
      setUrl(null);
      setErrorMsg(null);
      break;
    case 'ready':
      setUrl((e['url'] as string | undefined) ?? null);
      setState('verifying');
      setErrorMsg(null);
      break;
    case 'dns_verified':
      setUrl((e['url'] as string | undefined) ?? null);
      setState(e['dnsVerified'] ? 'ready' : 'unreachable');
      break;
    case 'error':
      console.warn('[settings/use-tunnel-status] tunnel error from daemon', e['error']);
      setState('error');
      setErrorMsg((e['error'] as string | undefined) ?? 'Tunnel failed to start');
      setUrl(null);
      break;
    case 'stopped':
      setState('idle');
      setUrl(null);
      setErrorMsg(null);
      break;
    default:
      break;
  }
}
