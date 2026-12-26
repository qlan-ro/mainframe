import { SearchItem } from '../shared/SearchItem';
import { useCallback } from 'react';
import { SettingRow } from '../shared/SettingRow';
import { TunnelStatusRow } from './TunnelStatusRow';
import { TunnelToggle } from './TunnelToggle';
import type { UseTunnelStatusResult } from './use-tunnel-status';

interface QuickTunnelSectionProps {
  tunnel: UseTunnelStatusResult;
}

export function QuickTunnelSection({ tunnel }: QuickTunnelSectionProps): React.ReactElement {
  const handleToggle = useCallback(async () => {
    if (tunnel.running) await tunnel.stop();
    else await tunnel.start();
  }, [tunnel]);

  return (
    <div data-testid="settings-remote-access-quick-tunnel-section">
      <TunnelToggle tunnel={tunnel} testId="quick-tunnel-toggle" onClick={() => void handleToggle()} />
      <SearchItem words="Address temporary">
        <SettingRow label="Address" description="The temporary address changes each time you connect." />
        <div role="status">
          <TunnelStatusRow state={tunnel.state} url={tunnel.url} onRetryVerify={tunnel.retryVerify} />
          {tunnel.state === 'error' && tunnel.errorMsg && <p className="text-xs text-fail">{tunnel.errorMsg}</p>}
        </div>
      </SearchItem>
    </div>
  );
}
