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
    <SettingRow label="Let paired devices connect" htmlFor={testId} description="Stays on after a restart.">
      <Switch
        id={testId}
        checked={running}
        disabled={togglingAction !== null}
        data-testid={testId}
        onCheckedChange={onClick}
      />
    </SettingRow>
  );
}
