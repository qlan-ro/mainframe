/**
 * useTunnelAttempt — the per-attempt lifecycle of a URL tab's tunnel (#281):
 * the attempt counter, the flags that feed `resolveUrlTabTarget`, the 120 s
 * watchdog, the start POST, and Retry. The tab shows a tunnel only once its
 * own start is acknowledged (#438).
 *
 * Every flag here is per *attempt* — a Retry bumps the counter and resets them
 * wholesale, which is what makes Retry work from `failed` and `stopped` alike.
 * Ownership is NOT here: it is per claim, lives in `tunnel-claim.ts`, and this
 * hook only reports the two things that move it (a start going out, and that
 * start being refused). `flags.everHadEntry` looks like `claim.sawEntry` and is
 * not: it is per attempt and drives the `stopped` body (D14), while `sawEntry`
 * is per claim and survives Retry.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { originScheme, type OriginScheme } from '@qlan-ro/mainframe-types';
import { startPortTunnel } from '@/lib/api/tunnel-ports';
import { clearPortTunnelEntry, reportPortTunnelError, type PortTunnelEntry } from '@/store/port-tunnels';
import { seedPortTunnels } from '@/store/port-tunnels-seed';
import { settleLateTunnelClaim } from './tunnel-consumers';
import { isSameTunnel, resolveUrlTabTarget, URL_TAB_TUNNEL_TIMEOUT_MS, type UrlTabTarget } from './resolve-url-target';
import type { ClaimSignal } from './tunnel-claim';

interface AttemptFlags {
  startUrl: string | null;
  startError: string | null;
  everHadEntry: boolean;
  timedOut: boolean;
}

/** A stable identity so the reset is a no-op re-render when nothing has changed. */
const FRESH: AttemptFlags = { startUrl: null, startError: null, everHadEntry: false, timedOut: false };

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export interface TunnelAttempt {
  target: UrlTabTarget;
  /** The only way out of `failed` and `stopped`; never fires on its own (D14). */
  retry: () => void;
}

export interface TunnelAttemptArgs {
  tabId: string;
  url: string;
  isLocal: boolean;
  daemonPort: number | null;
  httpPort: number;
  chatId: string | undefined;
  port: number | null;
  entry: PortTunnelEntry | undefined;
  /** Why the tunnel-list seed failed; Retry refetches it while `daemonPort` is unknown. */
  seedError: string | null;
  /** The daemon honours an HTTPS origin. */
  httpsOrigins: boolean;
  /** A never-activated rehydrated tab must start no tunnel and no watchdog. */
  active: boolean;
  /** This tab's consumer id: the daemon keeps the tunnel while any consumer holds it. */
  consumerId: string;
  note: (signal: ClaimSignal) => void;
}

export function useTunnelAttempt(args: TunnelAttemptArgs): TunnelAttempt {
  const { url, isLocal, daemonPort, httpPort, chatId, port, entry, seedError, httpsOrigins, active, note } = args;
  const [attempt, setAttempt] = useState(0);
  const { flags, onStartUrl, onStartError, onTimedOut } = useAttemptFlags(attempt, port, entry);

  const hasChat = chatId !== undefined && chatId !== '';
  const target = useMemo(
    () => resolveUrlTabTarget({ url, isLocal, daemonPort, entry, seedError, httpsOrigins, hasChat, ...flags }),
    [url, isLocal, daemonPort, entry, seedError, httpsOrigins, hasChat, flags],
  );
  const isPending = active && target.kind === 'pending';
  useTunnelWatchdog(isPending, attempt, onTimedOut);

  // This tab joined the tunnel its start answered with. Another tunnel on the
  // port (the `stopped` between them can be missed) is held by others only, so
  // a fresh attempt joins it before anything shows it (#438). Once per
  // replacement: an answer that still names another tunnel waits out the
  // watchdog instead of starting again.
  const replacement = replacementOf(flags.startUrl, entry);
  const rejoinedForRef = useRef<string | null>(null);
  useEffect(() => {
    if (replacement === null || rejoinedForRef.current === replacement) return;
    rejoinedForRef.current = replacement;
    setAttempt((n) => n + 1);
  }, [replacement]);

  // Every tab that shows a tunnel issues its own start, including one that
  // adopts a tunnel another tab or client opened: the daemon's answer is what
  // makes this tab a consumer, so the preview waits for it (#438).
  useStartRequest({
    enabled: isPending,
    tabId: args.tabId,
    consumerId: args.consumerId,
    scheme: originScheme(url) ?? 'http',
    port,
    httpPort,
    daemonPort,
    chatId,
    entry,
    attempt,
    note,
    onStartUrl,
    onStartError,
  });

  const retry = useCallback(() => {
    // Only a clear that actually happened is a local reset: `clearPortTunnelEntry`
    // no-ops on a `ready` entry, and claiming otherwise would zero the claim's
    // observation while the daemon still holds the tunnel.
    if (port !== null && clearPortTunnelEntry(port)) note({ type: 'local-clear', httpPort, port });
    // Without the daemon's own port nothing can start; fetch it again. The
    // start follows on its own once the seed lands, with no reconnect.
    if (daemonPort === null) seedPortTunnels(httpPort);
    setAttempt((n) => n + 1);
  }, [port, httpPort, daemonPort, note]);

  return { target, retry };
}

/** The URL of a tunnel that replaced the one this tab joined, or `null`. */
function replacementOf(startUrl: string | null, entry: PortTunnelEntry | undefined): string | null {
  if (startUrl === null || entry?.state !== 'ready' || entry.url === undefined) return null;
  return isSameTunnel(entry.url, startUrl) ? null : entry.url;
}

interface AttemptFlagsBinding {
  flags: AttemptFlags;
  onStartUrl: (startUrl: string) => void;
  onStartError: (error: string) => void;
  onTimedOut: () => void;
}

/** Owns the per-attempt flags and the two resets that keep them attached to the right attempt. */
function useAttemptFlags(
  attempt: number,
  port: number | null,
  entry: PortTunnelEntry | undefined,
): AttemptFlagsBinding {
  const [flags, setFlags] = useState<AttemptFlags>(FRESH);

  // Declared first so a Retry's or a retarget's reset lands before the effects
  // that read the flags.
  useEffect(() => {
    setFlags(FRESH);
  }, [attempt, port]);

  useEffect(() => {
    if (entry !== undefined) setFlags((f) => (f.everHadEntry ? f : { ...f, everHadEntry: true }));
  }, [entry]);

  const onStartUrl = useCallback((startUrl: string) => setFlags((f) => ({ ...f, startUrl })), []);
  const onStartError = useCallback((startError: string) => setFlags((f) => ({ ...f, startError })), []);
  const onTimedOut = useCallback(() => setFlags((f) => ({ ...f, timedOut: true })), []);

  return { flags, onStartUrl, onStartError, onTimedOut };
}

/** The 120s watchdog (D11): fires once per attempt while the tunnel is pending. */
function useTunnelWatchdog(active: boolean, attempt: number, onTimeout: () => void): void {
  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(onTimeout, URL_TAB_TUNNEL_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [active, attempt, onTimeout]);
}

interface StartRequestArgs {
  enabled: boolean;
  tabId: string;
  consumerId: string;
  /** The dev server's scheme, kept by the tunnel (#438). */
  scheme: OriginScheme;
  port: number | null;
  httpPort: number;
  daemonPort: number | null;
  chatId: string | undefined;
  entry: PortTunnelEntry | undefined;
  attempt: number;
  note: (signal: ClaimSignal) => void;
  onStartUrl: (startUrl: string) => void;
  onStartError: (error: string) => void;
}

/**
 * The start POST for the current attempt, issued at most once per (port,
 * attempt) pair. Nothing but values and callbacks crosses this seam: a
 * resolution or rejection that lands after its attempt is gone, or after the
 * tab unmounted, reaches the caller through neither, so ownership cannot leak
 * back in through a stale ref. A start that succeeds after its tab let go of
 * the port still claimed it on the daemon, so that claim is released.
 */
function useStartRequest(args: StartRequestArgs): void {
  const { enabled, tabId, consumerId, scheme, port, httpPort, daemonPort, chatId, entry, attempt } = args;
  const { note, onStartUrl, onStartError } = args;
  const issuedRef = useRef<{ port: number; attempt: number } | null>(null);
  const liveRef = useRef<{ port: number | null; attempt: number } | null>({ port, attempt });

  useEffect(() => {
    liveRef.current = { port, attempt };
    return () => {
      liveRef.current = null;
    };
  }, [port, attempt]);

  useEffect(() => {
    if (!enabled || port === null || daemonPort === null || !chatId) return;
    const issued = issuedRef.current;
    if (issued !== null && issued.port === port && issued.attempt === attempt) return;
    issuedRef.current = { port, attempt };

    // Observed as the POST goes out, not a gate on sending it: the daemon's
    // registry is the single-flight point, so a start that joins another
    // consumer's tunnel spawns no second cloudflared — but this tab only owns
    // the tunnel it saw come into existence (AC12).
    note({ type: 'start-issued', httpPort, port, attempt, entryExisted: entry !== undefined });

    const isLive = (): boolean => liveRef.current?.port === port && liveRef.current.attempt === attempt;
    startPortTunnel(httpPort, { port, chatId, consumerId, scheme }).then(
      ({ url: startUrl }) => {
        settleLateTunnelClaim(tabId, port, httpPort);
        if (isLive()) onStartUrl(startUrl);
      },
      (err: unknown) => {
        // A superseded attempt says nothing about the live one: its rejection
        // must neither revoke the current claim nor overwrite the store entry
        // the live attempt is driving.
        if (!isLive()) return;
        note({ type: 'start-rejected', httpPort, port, attempt });
        onStartError(message(err));
        reportPortTunnelError(port, message(err), 'client');
      },
    );
  }, [
    enabled,
    tabId,
    consumerId,
    scheme,
    port,
    daemonPort,
    chatId,
    httpPort,
    attempt,
    entry,
    note,
    onStartUrl,
    onStartError,
  ]);
}
