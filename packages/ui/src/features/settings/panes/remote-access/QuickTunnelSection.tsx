import { useCallback, type ReactNode } from 'react';
import { SearchItem } from '../shared/SearchItem';
import { AddressRow } from './AddressRow';
import { TunnelStatusRow } from './TunnelStatusRow';
import { TunnelToggle } from './TunnelToggle';
import type { UseTunnelStatusResult } from './use-tunnel-status';

interface QuickTunnelSectionProps {
  tunnel: UseTunnelStatusResult;
  /** The way to an address of your own. */
  children: ReactNode;
}

export function QuickTunnelSection({ tunnel, children }: QuickTunnelSectionProps): React.ReactElement {
  const handleToggle = useCallback(async () => {
    if (tunnel.running) await tunnel.stop();
    else await tunnel.start();
  }, [tunnel]);

  return (
    <div data-testid="settings-remote-access-quick-tunnel-section">
      <TunnelToggle tunnel={tunnel} testId="quick-tunnel-toggle" onClick={() => void handleToggle()} />
      <SearchItem words="Address temporary use your own address connector token Cloudflare">
        <AddressRow own={false}>{children}</AddressRow>
        <div role="status">
          <TunnelStatusRow state={tunnel.state} url={tunnel.url} onRetryVerify={tunnel.retryVerify} />
          {tunnel.state === 'error' && tunnel.errorMsg && <p className="text-xs text-fail">{tunnel.errorMsg}</p>}
        </div>
      </SearchItem>
    </div>
  );
}
