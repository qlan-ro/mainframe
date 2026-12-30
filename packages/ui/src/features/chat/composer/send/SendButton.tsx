import { ArrowUpIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { InputGroupButton } from '@/components/ui/input-group';
import { SendWays } from './SendWays';
import { ComposerHint } from '../composer-card-context';

export const ROUND =
  'grid size-7 shrink-0 place-items-center rounded-full p-0 transition-[background-color,border-color,color,opacity] active:not-aria-[haspopup]:translate-y-0 disabled:opacity-100';
/** The action the composer offers: a foreground disc, so it inverts with the theme (#626). */
export const FILLED = 'border-foreground bg-foreground text-card hover:bg-foreground hover:text-card hover:opacity-85';
export const IDLE = 'border-input text-faint';

export function SendButton({
  ready,
  reason,
  label = 'Send',
  side = false,
  testId = 'chat-composer-send',
}: {
  ready: boolean;
  /** Why it is off. */
  reason?: string;
  label?: string;
  /** The side chat can take it too. */
  side?: boolean;
  testId?: string;
}) {
  return (
    <ComposerHint label={<SendWays ways={[{ label, keys: '↵' }]} side={side} />}>
      <InputGroupButton
        size="sm"
        type="submit"
        data-testid={testId}
        aria-label={label}
        disabled={!ready}
        disabledReason={ready ? undefined : reason}
        className={cn(ROUND, ready ? FILLED : IDLE)}
      >
        <ArrowUpIcon className="size-4" />
      </InputGroupButton>
    </ComposerHint>
  );
}
