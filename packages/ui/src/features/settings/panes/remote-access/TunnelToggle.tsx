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
    <Switch
      aria-label="Remote access"
      checked={running}
      disabled={togglingAction !== null}
      data-testid={testId}
      onCheckedChange={onClick}
    />
  );
}
