import { SettingRow } from '../shared/SettingRow';
import { Switch } from '@/components/ui/switch';
import type { UseTunnelStatusResult } from './use-tunnel-status';

interface TunnelToggleProps {
  tunnel: UseTunnelStatusResult;
  testId: string;
  onClick: () => void;
}

export function TunnelToggle({ tunnel, testId, onClick }: TunnelToggleProps) {
  const { running, togglingAction } = tunnel;
  return (
    <SettingRow
      label="Remote access"
      htmlFor={testId}
      description="Let paired devices reach this worker through Cloudflare."
    >
      <Switch
        id={testId}
        aria-label="Remote access"
        checked={running}
        disabled={togglingAction !== null}
        data-testid={testId}
        onCheckedChange={onClick}
      />
    </SettingRow>
  );
}
