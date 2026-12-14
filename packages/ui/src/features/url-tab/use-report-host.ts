import { useEffect, useState, useSyncExternalStore } from 'react';
import { isTunnelEligiblePort } from '@qlan-ro/mainframe-types';
import { daemonWs } from '@/lib/daemon/ws-client';
import { usePortTunnelList, useTunnelDaemonPort } from '@/store/port-tunnels';

const subscribe = (notify: () => void) => daemonWs.subscribeConnection(notify);
const connected = () => daemonWs.connected;

async function fingerprint(origins: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(origins));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function useReportHost(hostUrl: string) {
  const online = useSyncExternalStore(subscribe, connected);
  const daemonPort = useTunnelDaemonPort();
  const tunnels = usePortTunnelList();
  const urls = tunnels.flatMap(({ port, state, dnsVerified, url }) =>
    daemonPort !== null && isTunnelEligiblePort(port, daemonPort) && state === 'ready' && dnsVerified && url
      ? [url]
      : [],
  );
  const origins = online ? [...new Set(urls)].sort().join(' ') : '';
  const [snapshot, setSnapshot] = useState<{ origins: string; query: string }>();
  useEffect(() => {
    if (!origins) return;
    let stale = false;
    void fingerprint(origins).then(
      (digest) => {
        if (!stale) setSnapshot({ origins, query: '?tunnels=' + digest });
      },
      () => {
        if (!stale) setSnapshot({ origins, query: '' });
      },
    );
    return () => {
      stale = true;
    };
  }, [origins]);
  if (!origins) return hostUrl;
  return snapshot?.origins === origins ? hostUrl + snapshot.query : null;
}
