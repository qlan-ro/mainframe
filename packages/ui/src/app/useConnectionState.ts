import { isWorkspace } from '../lib/daemon/workspace';
import { useState, useEffect, useRef } from 'react';
import type { DaemonTarget } from '@qlan-ro/mainframe-types';
import { getHost } from '../lib/host';
import { getActiveDaemon } from '../lib/daemon/active-daemon';
import {
  consumeBootFetch,
  discardBootPreflight,
  getBootDaemonPort,
  isBootHealthReady,
} from '../lib/daemon/boot-preflight';
import { isOwnDaemon, startLocalHistory } from './boot-local';
import { beginBootRestore } from '../features/sessions/runtime/boot-restore';
import { noteAnswer } from '../features/sessions/runtime/worker-sessions';

export type ConnectionState = 'connecting' | 'connected' | 'disconnected';

const POLL_INTERVAL_MS = 2000;
/**
 * Until the daemon first answers, /health is asked this often. At app start the shell spawns the
 * daemon and reports it before it listens; a refused connection fails at once, so a 2 s interval
 * here left a just-started daemon unnoticed for up to 2 s with the window showing "Starting up…".
 */
export const BOOT_POLL_INTERVAL_MS = 100;
/** The fast boot poll lasts this long from the first health check; a daemon that has not answered by then is polled at `POLL_INTERVAL_MS`. */
export const BOOT_POLL_WINDOW_MS = 15_000;
const HEALTH_TIMEOUT_MS = 3000;

/** Daemon health endpoint. IPv4 loopback — the daemon binds 127.0.0.1 only,
 *  and `localhost` resolves to ::1 first on IPv6 hosts (poll would never succeed). */
export function healthUrl(port: number): string {
  return `http://127.0.0.1:${port}/health`;
}

async function askHealth(url: string, ticket?: string | null): Promise<Response | null> {
  try {
    const preflight = !ticket && consumeBootFetch(url);
    if (preflight) {
      const res = await preflight;
      if (res.ok) return res;
    }
    const controller = new AbortController();
    const id = setTimeout(() => controller.abort(), HEALTH_TIMEOUT_MS);
    const res = await fetch(url, {
      signal: controller.signal,
      ...(ticket && {
        headers: { Authorization: 'Bearer ' + ticket },
        credentials: 'omit',
        redirect: 'error',
        cache: 'no-store',
      }),
    });
    clearTimeout(id);
    return res.ok ? res : null;
  } catch {
    return null;
  }
}

/** Whether `active` answers or, while the app boots, its own daemon on `port`. */
async function checkHealth(port: number, active: DaemonTarget | undefined): Promise<boolean> {
  const url = active ? active.baseUrl + '/health' : healthUrl(port);
  const answer = await askHealth(url, active && isWorkspace(active.id) ? active.token : null);
  if (!answer || active?.kind === 'remote') return answer != null;
  if (await isOwnDaemon(answer)) return true;
  discardBootPreflight();
  return false;
}

async function daemonFailure(): Promise<string | null> {
  try {
    return await getHost().daemon.failure();
  } catch (err) {
    console.warn('[useConnectionState] daemon failure unavailable', err);
    return null;
  }
}

function seedInitialBootTarget(port: number): void {
  startLocalHistory(port);
  beginBootRestore();
}

export function useConnectionState(): {
  state: ConnectionState;
  daemonStatus: string;
  /** Why this computer's daemon does not answer, once the shell knows. Null while it does, and for a remote one. */
  failure: string | null;
  port: number | null;
  /**
   * Latched true on the first successful /health and never reset. The data shell
   * gates its mount on this so the initial REST loads (projects/tags/threads)
   * fire only once the daemon HTTP server is actually listening — having the
   * port is not enough, the sidecar opens its port before it accepts requests.
   * Latched (not just `state === 'connected'`) so a transient post-boot blip
   * doesn't tear the mounted shell down.
   */
  ready: boolean;
} {
  const bootPort = getBootDaemonPort();
  const [initialSeeded] = useState(() => {
    if (bootPort != null && isBootHealthReady(bootPort)) {
      seedInitialBootTarget(bootPort);
      return true;
    }
    return false;
  });
  const [state, setState] = useState<ConnectionState>(initialSeeded ? 'connected' : 'connecting');
  const [daemonStatus, setDaemonStatus] = useState('initializing');
  const [failure, setFailure] = useState<string | null>(null);
  const [port, setPort] = useState<number | null>(bootPort);
  const [ready, setReady] = useState(initialSeeded);
  const portRef = useRef<number | null>(bootPort);
  /** Guards the local target seed — fires setActiveDaemon exactly once. */
  const seededRef = useRef(initialSeeded);

  useEffect(() => {
    let cancelled = false;
    let pollTimer: ReturnType<typeof setTimeout>;
    let firstPollAt: number | null = null;
    /** Fast until the daemon first answers, for at most `BOOT_POLL_WINDOW_MS`; then the liveness interval. */
    const nextPollMs = () =>
      !seededRef.current && firstPollAt != null && Date.now() - firstPollAt < BOOT_POLL_WINDOW_MS
        ? BOOT_POLL_INTERVAL_MS
        : POLL_INTERVAL_MS;

    let unlisten: (() => void) | undefined;

    async function poll() {
      if (cancelled) return;
      const currentPort = portRef.current;
      if (currentPort == null) {
        setState('connecting');
        pollTimer = setTimeout(() => void poll(), POLL_INTERVAL_MS);
        return;
      }
      // Before the local target is seeded, probe localhost to establish boot
      // readiness. Once an active daemon exists, probe IT (local OR remote) so
      // the connection state reflects the daemon the app is actually talking to
      // — a failing remote must flip to 'disconnected', not stay green because
      // the local sidecar is still healthy.
      firstPollAt ??= Date.now();
      const active = seededRef.current ? getActiveDaemon() : undefined;
      const healthy = await checkHealth(currentPort, active);
      const reason = healthy || active?.kind === 'remote' ? null : await daemonFailure();
      if (cancelled) return;
      setState(healthy ? 'connected' : 'disconnected');
      setFailure(reason);
      if (healthy) {
        if (active?.kind === 'remote') noteAnswer(active.id);
        setReady(true); // one-way latch — never reset to false
        if (!seededRef.current) {
          seededRef.current = true;
          seedInitialBootTarget(currentPort);
        }
      }
      pollTimer = setTimeout(() => void poll(), nextPollMs());
    }

    // Acquire the daemon port (+ status). When the native shell injected the port
    // at document start, poll /health immediately while fetching status in parallel.
    async function acquirePort() {
      if (portRef.current != null) {
        void poll();
        try {
          const s = await getHost().daemon.status();
          if (!cancelled) setDaemonStatus(s);
        } catch (err) {
          console.warn('[useConnectionState] daemon status unavailable', err);
        }
        return;
      }
      try {
        const [p, s] = await Promise.all([getHost().daemon.port(), getHost().daemon.status()]);
        if (cancelled) return;
        setPort(p);
        portRef.current = p;
        setDaemonStatus(s);
        void poll();
      } catch (err) {
        if (cancelled) return;
        console.warn('[useConnectionState] daemon port unavailable — retrying', err);
        setState('disconnected');
        setDaemonStatus('unavailable');
        pollTimer = setTimeout(() => void acquirePort(), POLL_INTERVAL_MS);
      }
    }

    async function init() {
      // Register the daemon:status listener in parallel so it never delays /health.
      const statusListener = getHost()
        .daemon.onStatus((status) => setDaemonStatus(status))
        .then((fn) => {
          if (cancelled) fn();
          else unlisten = fn;
        })
        .catch((err) => {
          console.warn('[useConnectionState] daemon status listener failed', err);
        });
      void acquirePort();
      await statusListener;
    }

    void init();

    return () => {
      cancelled = true;
      clearTimeout(pollTimer);
      unlisten?.();
    };
  }, []);

  return { state, daemonStatus, failure, port, ready };
}
