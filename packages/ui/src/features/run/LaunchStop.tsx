/**
 * LaunchStop — a live launch row's Stop. It sits beside the row's button, over
 * the value at its end, and shows on hover or keyboard focus.
 */
import { useRef } from 'react';
import { StopIcon } from '@/components/ui/glyphs';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
import { useFocusLoss } from '@/features/session-panel/use-row-focus';

/** The box around the row's button and its Stop. */
export const LAUNCH_ROW = 'group/launch relative';
/** The row's value, which makes way for the Stop. */
export const LAUNCH_VALUE_AWAY = 'group-hover/launch:opacity-0 group-has-focus-visible/launch:opacity-0';

interface LaunchStopProps {
  name: string;
  testId: string;
  onStop: () => void;
  /** The process ended with the focus on its Stop. */
  onFocusLost: () => void;
}

export function LaunchStop({ name, testId, onStop, onFocusLost }: LaunchStopProps) {
  const ref = useRef<HTMLButtonElement>(null);
  useFocusLoss(ref, onFocusLost);
  return (
    <span className="pointer-events-none absolute inset-y-0 right-2 flex items-center opacity-0 group-hover/launch:pointer-events-auto group-hover/launch:opacity-100 group-has-focus-visible/launch:pointer-events-auto group-has-focus-visible/launch:opacity-100">
      <Hint label="Stop">
        <Button
          ref={ref}
          data-testid={testId}
          aria-label={`Stop ${name}`}
          variant="ghost"
          size="icon-xs"
          onClick={onStop}
          className="hover:bg-foreground/8"
        >
          <StopIcon className="size-3 text-crit" fill="currentColor" aria-hidden />
        </Button>
      </Hint>
    </span>
  );
}
