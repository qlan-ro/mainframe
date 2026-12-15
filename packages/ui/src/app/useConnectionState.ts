/**
 * Polls the daemon HTTP /health endpoint and reflects connection state.
 *
 * Auth notes (verified against packages/core/src/server/middleware/auth.ts):
 * - `/health` is explicitly bypass-listed — no auth header needed.
 * - The auth secret is in `~/.mainframe/config.json` → `authSecret` field,
 *   accessible via the `get_auth_token` Tauri command (see bridge.ts).
 *   The secret is used for WebSocket and non-localhost API calls only.
 * - Since Tauri runs on localhost, HTTP API calls are also trusted without
 *   a token (isLocalhost() bypass in the auth middleware).
 */
import { useState, useEffect, useRef } from 'react';
import { getHost } from '../lib/host';
import { getActiveDaemon, setActiveDaemon } from '../lib/daemon/active-daemon';
import { consumeBootFetch, getBootDaemonPort, isBootHealthReady } from '../lib/daemon/boot-preflight';
import { startBootChatPrewarm } from '../features/sessions/runtime/boot-chat-prewarm';
import { beginBootRestore } from '../features/sessions/runtime/boot-restore';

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

/** Calls an unauthenticated /health liveness endpoint (any daemon base URL). */
async function checkHealthUrl(url: string): Promise<boolean> {
  try {
    const preflight = consumeBootFetch(url);
    if (preflight) {
      const res = await preflight;
      if (res.ok) return true;
    }
    const controller = new AbortController();
    const id = setTimeout(() => controller.abort(), HEALTH_TIMEOUT_MS);
    // The daemon registers /health (not /api/health) and the auth middleware
    // bypasses it, so no token is needed for local or remote.
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(id);
    return res.ok;
  } catch {
    return false;
  }
}

function seedInitialBootTarget(port: number): void {
  setActiveDaemon({
    id: 'local',
    kind: 'local',
    label: 'Local',
    baseUrl: `http://127.0.0.1:${port}`,
    token: null,
  });
  startBootChatPrewarm(port);
  beginBootRestore();
}

export function useConnectionState(): {
  state: ConnectionState;
  daemonStatus: string;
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
      const healthTarget = seededRef.current ? `${getActiveDaemon().baseUrl}/health` : healthUrl(currentPort);
      const healthy = await checkHealthUrl(healthTarget);
      if (cancelled) return;
      setState(healthy ? 'connected' : 'disconnected');
      if (healthy) {
        setReady(true); // one-way latch — never reset to false
        if (!seededRef.current) {
          seededRef.current = true;
          setActiveDaemon({
            id: 'local',
            kind: 'local',
            label: 'Local',
            baseUrl: `http://127.0.0.1:${currentPort}`,
            token: null,
          });
          // The earliest the daemon is known to answer: ask for the remembered chat now, not after
          // the shell has mounted, loaded the session list and picked a chat to open.
          startBootChatPrewarm(currentPort);
          // From here until the restore is decided the shell does not paint its session surfaces.
          // Begun in the same tick as `ready`, so the shell never renders a frame before the hold.
          beginBootRestore();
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

  return { state, daemonStatus, port, ready };
}
