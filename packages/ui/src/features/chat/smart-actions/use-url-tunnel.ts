/**
 * A local-server link's tunnel (#279), kept out of the component so the link
 * stays presentational.
 *
 * Every transition rides `tunnel:status` events through `store/port-tunnels`;
 * the start POST is only a trigger. `TunnelManager::start` resolves after DNS
 * verification (~45 s), so gating anything on it would pin `tunnelling…` long
 * after a usable URL exists.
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
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { useDaemonIsLocal } from '@/lib/daemon/use-daemon-is-local';
import { useChatId } from '@/features/chat/tools/chat-tool-context';

export interface UrlTunnelController {
  isLocal: boolean;
  entry: PortTunnelEntry | undefined;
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

  // Set on the click that starts a tunnel, so only the link the user clicked
  // opens a window when the port goes ready — other links for the same port
  // just follow the state.
  const pendingOpenRef = useRef(false);
  const [starting, setStarting] = useState(false);

  const openExternal = useOpenExternal();

  useEffect(() => {
    if (!entry) return;
    if (entry.state === 'ready' && pendingOpenRef.current) {
      pendingOpenRef.current = false;
      setStarting(false);
      if (entry.url) openExternal(entry.url);
      mfToast.success(`Tunnel open — anyone with this link can reach port ${port} on the daemon machine`);
      return;
    }
    if (entry.state === 'error') {
      pendingOpenRef.current = false;
      setStarting(false);
    }
  }, [entry, openExternal, port]);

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
    if (entry?.state === 'ready' && entry.url) {
      openExternal(entry.url);
      return;
    }
    if (!chatId) {
      console.warn('[smart-actions] no chat id in scope; cannot start a port tunnel');
      return;
    }
    pendingOpenRef.current = true;
    setStarting(true);
    startPortTunnel(daemonPort, { port, chatId, scheme }).catch((err: unknown) => {
      pendingOpenRef.current = false;
      setStarting(false);
      // This link's start failed; the daemon said nothing. Marking the entry
      // client-written keeps it out of a URL tab's claim evidence (#281 D10).
      reportPortTunnelError(port, message(err), 'client');
    });
  }, [chatId, daemonPort, entry, href, httpsOrigins, isLocal, openExternal, port]);

  const stop = useCallback(() => {
    // No optimistic removal: the entry clears on the daemon's `stopped` event,
    // so a failed stop leaves the link honest about the tunnel still being up.
    stopPortTunnel(daemonPort, port).catch((err: unknown) => {
      mfToast.error(`Couldn’t stop the tunnel on port ${port}`, { description: message(err) });
    });
  }, [daemonPort, port]);

  return { isLocal, entry, busy: starting || entry?.state === 'starting', open, stop };
}
