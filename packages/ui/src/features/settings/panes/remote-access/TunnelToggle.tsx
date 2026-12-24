import { RotateCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { UseTunnelStatusResult } from './use-tunnel-status';

interface TunnelToggleProps {
  tunnel: UseTunnelStatusResult;
  /** How it looks while it starts the tunnel. Stop is always quiet. */
  variant: 'default' | 'outline';
  testId: string;
  onClick: () => void;
}

export function TunnelToggle({ tunnel, variant, testId, onClick }: TunnelToggleProps) {
  const { running, togglingAction } = tunnel;
  const busy = togglingAction === 'stop' ? 'Stopping…' : 'Starting…';
  return (
    <Button
      size="sm"
      variant={running ? 'outline' : variant}
      data-testid={testId}
      onClick={onClick}
      disabled={togglingAction !== null}
    >
      {togglingAction && <RotateCw className="animate-spin" />}
      {togglingAction ? busy : running ? 'Stop' : 'Start'}
    </Button>
  );
}
