import { Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { AutomationSummary } from '../contract';
import { formatFirstRun } from '../domain/moments';
import { useStartRun } from './DetailsHeaderActions';

/** An automation that never ran offers to run once, to show what will come. */
export function FirstTry({ automation, now }: { automation: AutomationSummary; now: number }) {
  const { running, start } = useStartRun(automation.id);
  const { nextRunAt } = automation;
  return (
    <div data-testid="automations-first-try" className="flex flex-col items-start gap-3 px-[20px] pt-[18px] text-body">
      <p>
        {nextRunAt != null && (
          <>
            It runs for the first time <strong className="font-semibold">{formatFirstRun(nextRunAt, now)}</strong>.
            <br />
          </>
        )}
        <span className="text-muted-foreground">
          Try it now to see what you will get{nextRunAt != null && ' then'}.
        </span>
      </p>
      <Button data-testid="automations-first-try-run" busy={running} onClick={() => void start()}>
        <Play fill="currentColor" aria-hidden />
        Try it now
      </Button>
    </div>
  );
}
