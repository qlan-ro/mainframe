/**
 * Localhost-URL classification and the `/api/tunnel/ports` wire contract for
 * the in-chat tunnel chips (#279). Pure and React-free.
 */

/** `0.0.0.0` is what dev servers print for "every interface"; from a browser it means this machine. */
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '0.0.0.0', '[::1]']);
const DEFAULT_PORTS: Record<string, number> = { 'http:': 80, 'https:': 443 };

/**
 * Reads the effective port out of a loopback http(s) URL. Classification
 * only — whether that port may be tunnelled is {@link isTunnelEligiblePort}.
 */
export function classifyLocalhostUrl(href: string): { port: number } | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  const defaultPort = DEFAULT_PORTS[url.protocol];
  if (defaultPort === undefined || !LOOPBACK_HOSTS.has(url.hostname)) return null;
  return { port: url.port ? Number(url.port) : defaultPort };
}

/** How a port tunnel reaches its dev server. */
export type OriginScheme = 'http' | 'https';

/**
 * The scheme of an http(s) URL, or `null`. A port tunnel must keep it: a dev
 * server that only speaks HTTPS cannot be reached over plain HTTP, and
 * forwarding it there would silently downgrade it.
 */
export function originScheme(href: string): OriginScheme | null {
  try {
    const { protocol } = new URL(href);
    if (protocol === 'http:') return 'http';
    if (protocol === 'https:') return 'https';
  } catch {
    /* expected: an unparsable href has no scheme */
  }
  return null;
}

/**
 * The daemon's refusal when a port already has a tunnel over the other
 * scheme, verbatim (`TunnelStartError::SchemeMismatch`).
 */
export function schemeMismatchReason(port: number, running: OriginScheme, requested: OriginScheme): string {
  return `Port ${port} is already tunnelled over ${running.toUpperCase()}; stop that tunnel to open it over ${requested.toUpperCase()}`;
}

/** Shown instead of starting an HTTPS tunnel on a daemon that predates `scheme`. */
export const HTTPS_ORIGINS_UNSUPPORTED =
  'This daemon can’t tunnel HTTPS dev servers. Update Mainframe on the daemon’s machine, or serve the app over HTTP.';

/**
 * Privileged ports stay unreachable: one authenticated call would otherwise
 * publish SSH or any system service on an unauthenticated public URL. The
 * daemon's own port is excluded because the daemon-self tunnel already covers
 * it, and the daemon route rejects both.
 */
export function isTunnelEligiblePort(port: number, daemonPort: number): boolean {
  return port >= 1024 && port <= 65535 && port !== daemonPort;
}

/**
 * Label prefix that scopes a `TunnelManager` entry to a forwarded port.
 * Mirrored in Rust by `PORT_TUNNEL_LABEL_PREFIX`
 * (`crates/mainframe-launch/src/port_tunnel_registry.rs`).
 */
export const PORT_TUNNEL_LABEL_PREFIX = 'port:';

export function portTunnelLabel(port: number): string {
  return `${PORT_TUNNEL_LABEL_PREFIX}${port}`;
}

/** Returns `null` for every label that is not a port tunnel's (`daemon`, `preview:*`). */
export function parsePortTunnelLabel(label: string): number | null {
  if (!label.startsWith(PORT_TUNNEL_LABEL_PREFIX)) return null;
  const rest = label.slice(PORT_TUNNEL_LABEL_PREFIX.length);
  if (!/^\d+$/.test(rest)) return null;
  const port = Number(rest);
  return port >= 1 && port <= 65535 ? port : null;
}

export interface PortTunnelStartRequest {
  port: number;
  chatId: string;
  /**
   * Who is showing the tunnel — one client's tab. The daemon keeps the tunnel
   * until its last consumer releases it. Omitted, the start pins the tunnel
   * until an explicit stop (a chat chip, or an older client).
   */
  consumerId?: string;
  /** The dev server's scheme; omitted means `http`. */
  scheme?: OriginScheme;
}

export interface PortTunnelReleaseRequest {
  port: number;
  consumerId: string;
}

export interface PortTunnelReleaseResult {
  /** The consumer held the port's tunnel and let go. */
  released: boolean;
  /** It was the last holder, so the daemon stopped the tunnel. */
  stopped: boolean;
}

export interface PortTunnelStartResponse {
  url: string;
  port: number;
}

export interface PortTunnelInfo {
  port: number;
  url?: string;
  state: 'starting' | 'ready';
  /** Absent from a daemon that predates HTTPS origins (it always used HTTP). */
  scheme?: OriginScheme;
  /**
   * Whether the hostname resolved at the tunnel's last DNS check: `false` after
   * a timed-out check, `null` while starting. Absent from an older daemon.
   */
  dnsVerified?: boolean | null;
}

export interface PortTunnelVerifyResult {
  dnsVerified: boolean;
  /**
   * The tunnel URL the check was about (additive, #438). A reply naming
   * another URL than the one a client asked about is for a replaced tunnel.
   */
  url?: string;
}

export interface PortTunnelsList {
  tunnels: PortTunnelInfo[];
  /**
   * The daemon's own HTTP port, which the client cannot infer: a remote daemon
   * is reached through a portless tunnel URL, so the client would otherwise
   * fall back to the *local* daemon's port and chip a link this route rejects.
   */
  daemonPort: number;
  /**
   * The daemon honours `scheme` on a start. An older daemon omits it and would
   * forward an HTTPS dev server over plain HTTP, so the client refuses to
   * start an HTTPS tunnel there.
   */
  httpsOrigins?: boolean;
}
