/**
 * useDnsRecheck — the Retry for a tunnel whose DNS check timed out (#438).
 *
 * cloudflared registers a quick tunnel before Cloudflare's edge DNS resolves
 * it, and the daemon gives up waiting after a while. The tunnel may still
 * work, so the tab keeps loading it, but it says the address has not resolved
 * and offers a recheck. Only a recheck that resolves marks the tunnel
 * verified; the daemon broadcasts its outcome, and the reply is applied too in
 * case that broadcast is missed, but only to the tunnel it was about.
 */
import { useCallback, useState } from 'react';
import { verifyPortTunnelDns } from '@/lib/api/tunnel-ports';
import { applyPortTunnelDnsCheck, type PortTunnelEntry } from '@/store/port-tunnels';
import { mfToast } from '@/lib/toast';

export interface DnsRecheck {
  /** Offered only while a loaded tunnel's last DNS check timed out. */
  recheck: (() => void) | null;
  checking: boolean;
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function useDnsRecheck({
  httpPort,
  port,
  entry,
  loaded,
}: {
  httpPort: number;
  port: number | null;
  entry: PortTunnelEntry | undefined;
  loaded: boolean;
}): DnsRecheck {
  const [checking, setChecking] = useState(false);

  const checkedUrl = entry?.url;
  const run = useCallback(() => {
    if (port === null || checkedUrl === undefined) return;
    setChecking(true);
    verifyPortTunnelDns(httpPort, port)
      .then(({ dnsVerified, url }) => {
        // Bound to the tunnel this check was asked about: a reply naming
        // another tunnel, or landing after the port's tunnel was replaced, is
        // stale and says nothing about the one shown now.
        if (url !== undefined && url !== checkedUrl) return;
        applyPortTunnelDnsCheck(port, checkedUrl, dnsVerified);
      })
      .catch((err: unknown) => {
        mfToast.error(`Couldn’t check the tunnel for port ${port}`, { description: message(err) });
      })
      .finally(() => setChecking(false));
  }, [httpPort, port, checkedUrl]);

  const offered = loaded && port !== null && entry?.state === 'ready' && entry.dnsTimedOut === true;
  return { recheck: offered ? run : null, checking };
}
