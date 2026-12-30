/** The only failure control of a step, for the kinds of step that can fail. Writes `step.keepGoing`. */
import { Switch } from '@/components/ui/switch';

export interface FailureToggleProps {
  keepGoing: boolean;
  onChange: (next: boolean) => void;
  testId: string;
}

export function FailureToggle({ keepGoing, onChange, testId }: FailureToggleProps) {
  return (
    <label className="inline-flex w-fit items-center gap-2.5">
      <Switch data-testid={testId} checked={keepGoing} onCheckedChange={onChange} />
      <span className="text-xs text-muted-foreground">Keep going if this step fails</span>
    </label>
  );
}
