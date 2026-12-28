import { Crosshair } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';

interface PickButtonProps {
  hint: string;
  testId: string;
  active: boolean;
  disabledReason?: string;
  onClick: () => void;
}

/** Turns on picking what to show the agent, in a web page or in a picture. */
export function PickButton({ hint, testId, active, disabledReason, onClick }: PickButtonProps) {
  return (
    <Hint label={hint}>
      <Button
        size="xs"
        variant="outline"
        className={active ? 'text-primary' : undefined}
        data-testid={testId}
        aria-pressed={active}
        disabledReason={disabledReason}
        onClick={onClick}
      >
        <Crosshair />
        Add to message
      </Button>
    </Hint>
  );
}
