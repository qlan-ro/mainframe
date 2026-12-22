/**
 * A local-server link's tunnel (#279), kept out of the component so the link
 * stays presentational.
 *
 * Every transition rides `tunnel:status` events through `store/port-tunnels`;
 * the start POST is only a trigger.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { HTTPS_ORIGINS_UNSUPPORTED, originScheme, schemeMismatchReason } from '@qlan-ro/mainframe-types';
import { useOpenExternal } from '../links/use-open-link';
import { mfToast } from '@/lib/toast';
import { startPortTunnel, stopPortTunnel } from '@/lib/api/tunnel-ports';
import {
  usePortTunnel,
  reportPortTunnelError,
  useTunnelHttpsOrigins,
  tunnelScheme,
  type PortTunnelEntry,
} from '@/store/port-tunnels';
import { composeTunnelUrl } from '@/features/url-tab/resolve-url-target';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { useDaemonIsLocal } from '@/lib/daemon/use-daemon-is-local';
import { useChatId } from '@/features/chat/tools/chat-tool-context';

// A new address resolves within about 10 s, and a browser sent there sooner remembers that it did not.
// The daemon's own check can miss it for the same reason, so it gets no longer than this.
const DNS_WAIT_MS = 15_000;

export interface UrlTunnelController {
  isLocal: boolean;
  entry: PortTunnelEntry | undefined;
  /** Where the link goes through its tunnel, once that has an address. */
  address: string | undefined;
  /** Disabled while a start is in flight or the daemon reports `starting`. */
  busy: boolean;
  open: () => void;
  stop: () => void;
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function useUrlTunnel(href: string, port: number): UrlTunnelController {
  const daemonPort = useDaemonPort();
  const isLocal = useDaemonIsLocal();
  const chatId = useChatId();
  const entry = usePortTunnel(port);
  const httpsOrigins = useTunnelHttpsOrigins();
  const address = !isLocal && entry?.url ? composeTunnelUrl(entry.url, href) : undefined;
  const toastId = `port-tunnel-${port}`;

  // Set on the click that starts a tunnel, so only the link the user clicked
  // opens a window when the port goes ready — other links for the same port
  // just follow the state.
  const pendingOpenRef = useRef(false);
  const [starting, setStarting] = useState(false);

  const openExternal = useOpenExternal();

  useEffect(() => {
    if (!entry || !pendingOpenRef.current) return;
    const settle = () => {
      pendingOpenRef.current = false;
      setStarting(false);
    };
    if (entry.state === 'error') {
      settle();
      mfToast.dismiss(toastId);
    }
    if (entry.state !== 'ready' || !address) return;
    const openNow = () => {
      settle();
      openExternal(address);
      mfToast.success(`Tunnel open — anyone with this link can reach port ${port} on the daemon machine`, {
        id: toastId,
      });
    };
    const checked = entry.dnsVerified === true || entry.dnsTimedOut === true;
    const timer = setTimeout(openNow, checked ? 0 : DNS_WAIT_MS);
    return () => clearTimeout(timer);
  }, [entry, address, openExternal, port, toastId]);

  useEffect(
    () => () => {
      if (pendingOpenRef.current) mfToast.dismiss(toastId);
    },
    [toastId],
  );

  const open = useCallback(() => {
    if (isLocal) {
      openExternal(href);
      return;
    }
    // The tunnel must reach the dev server the way the link does: an HTTPS
    // server is never opened through a plain HTTP origin (#438). Both checks
    // come before reusing a tunnel: a daemon without HTTPS origins only ever
    // tunnels plain HTTP, whatever its entry says.
    const scheme = originScheme(href) ?? 'http';
    if (scheme === 'https' && !httpsOrigins) {
      // A tunnel on the port stays usable for its HTTP links; the refusal is
      // about this link, so it is told directly instead of through the store,
      // which ignores an error for a live tunnel and would fail a starting one.
      if (entry === undefined || entry.state === 'error') {
        reportPortTunnelError(port, HTTPS_ORIGINS_UNSUPPORTED, 'client');
      } else {
        mfToast.error(`Couldn’t tunnel port ${port}`, { description: HTTPS_ORIGINS_UNSUPPORTED });
      }
      return;
    }
    if (entry !== undefined && entry.state !== 'error' && tunnelScheme(entry) !== scheme) {
      mfToast.error(`Couldn’t tunnel port ${port}`, {
        description: schemeMismatchReason(port, tunnelScheme(entry), scheme),
      });
      return;
    }
    if (entry?.state === 'ready' && address) {
      openExternal(address);
      return;
    }
    if (!chatId) {
      console.warn('[smart-actions] no chat id in scope; cannot start a port tunnel');
      return;
    }
    pendingOpenRef.current = true;
    setStarting(true);
    mfToast.info(`Opening a tunnel to port ${port}…`, { id: toastId, duration: Infinity });
    startPortTunnel(daemonPort, { port, chatId, scheme }).catch((err: unknown) => {
      // Already opened, or stopped by the user: the start ending is not a failure.
      if (!pendingOpenRef.current) return;
      pendingOpenRef.current = false;
      setStarting(false);
      mfToast.dismiss(toastId);
      // This link's start failed; the daemon said nothing. Marking the entry
      // client-written keeps it out of a URL tab's claim evidence (#281 D10).
      reportPortTunnelError(port, message(err), 'client');
    });
  }, [chatId, daemonPort, entry, address, href, httpsOrigins, isLocal, openExternal, port, toastId]);

  const stop = useCallback(() => {
    // No optimistic removal: the entry clears on the daemon's `stopped` event,
    // so a failed stop leaves the link honest about the tunnel still being up.
    pendingOpenRef.current = false;
    setStarting(false);
    mfToast.dismiss(toastId);
    stopPortTunnel(daemonPort, port).catch((err: unknown) => {
      mfToast.error(`Couldn’t stop the tunnel on port ${port}`, { description: message(err) });
    });
  }, [daemonPort, port, toastId]);

  return { isLocal, entry, address, busy: starting || entry?.state === 'starting', open, stop };
}
