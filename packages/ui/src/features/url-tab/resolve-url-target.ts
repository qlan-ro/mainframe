/**
 * resolveUrlTabTarget / composeTunnelUrl — pure tunnel-state resolution for a
 * `url` workspace tab (#281). Table-drives the priority-ordered contract below over
 * a snapshot of the port-tunnels store, this tab's own start attempt, and its
 * watchdog — never touches the store directly, so every case is a pure input.
 */
import {
  classifyLocalhostUrl,
  HTTPS_ORIGINS_UNSUPPORTED,
  isTunnelEligiblePort,
  originScheme,
  schemeMismatchReason,
  type OriginScheme,
} from '@qlan-ro/mainframe-types';
import { normalizePreviewUrl } from '../preview/normalize-url';
import { tunnelScheme, type PortTunnelEntry } from '../../store/port-tunnels';

export type UrlTabTarget =
  | { kind: 'direct'; url: string }
  | { kind: 'tunnelled'; url: string }
  | { kind: 'pending'; port: number }
  | { kind: 'rejected'; port: number; reason: string }
  | { kind: 'failed'; error: string }
  | { kind: 'stopped'; port: number }
  | { kind: 'invalid'; url: string };

export interface UrlTabTunnelInput {
  /** Normalized, user-committed address. */
  url: string;
  isLocal: boolean;
  /** The daemon's own port from the tunnel snapshot — not the HTTP client port. */
  daemonPort: number | null;
  entry: PortTunnelEntry | undefined;
  /**
   * The URL this tab's own POST /tunnel/ports/start returned: the daemon's
   * acknowledgement that this tab holds the tunnel. Nothing is shown through
   * a tunnel before it, not even one another client already opened (#438).
   */
  startUrl: string | null;
  /** Why this attempt's start (or join) was refused, or `null`. */
  startError: string | null;
  /** A chat is in scope to start the tunnel for; without one nothing can. */
  hasChat: boolean;
  /** The 120s watchdog fired. */
  timedOut: boolean;
  /** An entry existed for this port during this attempt and then disappeared. */
  everHadEntry: boolean;
  /** Why `GET /api/tunnel/ports` failed — the reason `daemonPort` is still unknown. */
  seedError?: string | null;
  /** The daemon honours an HTTPS origin; without it an HTTPS URL is refused before launch. */
  httpsOrigins?: boolean;
}

export const URL_TAB_TUNNEL_TIMEOUT_MS = 120_000;

/** The daemon's own rejection strings, verbatim — `null` when the port is tunnel-eligible. */
export function portRejectionReason(port: number, daemonPort: number): string | null {
  if (port < 1024) return 'Port must be 1024 or higher';
  if (port === daemonPort) return 'This is Mainframe’s own port, which can’t be tunnelled';
  if (!isTunnelEligiblePort(port, daemonPort)) return `Port ${port} cannot be tunnelled`;
  return null;
}

/** Steps 5–8: what to show once the URL is loopback, has a daemon port, and is tunnel-eligible. */
function resolveEntryTarget(input: UrlTabTunnelInput, port: number, scheme: OriginScheme): UrlTabTarget {
  const { entry, startUrl, startError, timedOut, everHadEntry, url } = input;

  // A refused join leaves a live entry the store will not downgrade; the
  // refusal still means this tab holds nothing, so it must not look usable.
  if (startError !== null) return { kind: 'failed', error: startError };
  if (!input.hasChat) {
    return { kind: 'failed', error: `Open a session to tunnel port ${port}: a tunnel is started for a session` };
  }

  if (entry === undefined) {
    if (everHadEntry) return { kind: 'stopped', port };
    return startUrl !== null ? { kind: 'tunnelled', url: composeTunnelUrl(startUrl, url) } : { kind: 'pending', port };
  }

  if (entry.state === 'error') return { kind: 'failed', error: entry.error ?? 'Tunnel failed to start' };
  // One tunnel per port: a tunnel to the other scheme would forward this URL
  // to the wrong origin, an HTTPS dev server over plain HTTP included.
  if (tunnelScheme(entry) !== scheme) {
    return { kind: 'failed', error: schemeMismatchReason(port, tunnelScheme(entry), scheme) };
  }

  // The acknowledgement is for the tunnel it named: a replacement on the same
  // port needs a join of its own before this tab may show it (#438).
  const tunnelOrigin = entry.state === 'ready' ? (entry.url ?? startUrl) : undefined;
  if (tunnelOrigin && startUrl !== null && isSameTunnel(tunnelOrigin, startUrl)) {
    return { kind: 'tunnelled', url: composeTunnelUrl(tunnelOrigin, url) };
  }

  if (timedOut) return { kind: 'failed', error: 'The tunnel did not produce a URL within 120 seconds' };
  return { kind: 'pending', port };
}

/**
 * Without the daemon's own port the tab cannot tell whether its port may be
 * tunnelled. A failed or hung tunnel-list fetch would leave it pending forever,
 * so both become a failure whose Retry refetches the list.
 */
function unseededTarget(input: UrlTabTunnelInput, port: number): UrlTabTarget {
  if (input.seedError) {
    return { kind: 'failed', error: `Couldn’t load the worker’s tunnel settings: ${input.seedError}` };
  }
  if (input.timedOut) {
    return { kind: 'failed', error: 'The worker did not report its tunnel settings within 120 seconds' };
  }
  return { kind: 'pending', port };
}

export function resolveUrlTabTarget(input: UrlTabTunnelInput): UrlTabTarget {
  const { url, isLocal, daemonPort } = input;
  if (normalizePreviewUrl(url) === null) return { kind: 'invalid', url };
  if (isLocal) return { kind: 'direct', url };

  const local = classifyLocalhostUrl(url);
  if (local === null) return { kind: 'direct', url };
  if (daemonPort === null) return unseededTarget(input, local.port);

  const reason = portRejectionReason(local.port, daemonPort);
  if (reason !== null) return { kind: 'rejected', port: local.port, reason };

  // An older daemon ignores the scheme and would forward an HTTPS dev server
  // over plain HTTP; refuse before anything launches.
  const scheme = originScheme(url) ?? 'http';
  if (scheme === 'https' && input.httpsOrigins !== true) {
    return { kind: 'rejected', port: local.port, reason: HTTPS_ORIGINS_UNSUPPORTED };
  }

  return resolveEntryTarget(input, local.port, scheme);
}

/** Whether two tunnel URLs name the same tunnel: the same origin. */
export function isSameTunnel(a: string, b: string): boolean {
  try {
    return new URL(a).origin === new URL(b).origin;
  } catch {
    /* expected: both come from the daemon; unparsable ones compare verbatim */
    return a === b;
  }
}

/** Append the path/query/hash of `originalUrl` onto `tunnelOrigin`; unparsable input passes through unchanged. */
export function composeTunnelUrl(tunnelOrigin: string, originalUrl: string): string {
  try {
    const tunnel = new URL(tunnelOrigin);
    const original = new URL(originalUrl);
    return `${tunnel.origin}${original.pathname}${original.search}${original.hash}`;
  } catch {
    /* expected: defensive only — both inputs come from already-validated sources */
    return tunnelOrigin;
  }
}
