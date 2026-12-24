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
      <SettingRow
        label="Quick tunnel"
        description="Goes through trycloudflare.com and has a new address each time it starts."
      >
        <TunnelToggle
          tunnel={tunnel}
          variant="outline"
          testId="quick-tunnel-toggle"
          onClick={() => void handleToggle()}
        />
      </SettingRow>
      <TunnelStatusRow state={tunnel.state} url={tunnel.url} onRetryVerify={tunnel.retryVerify} />
      {tunnel.state === 'error' && tunnel.errorMsg && <p className="text-xs text-fail">{tunnel.errorMsg}</p>}
    </div>
  );
}
