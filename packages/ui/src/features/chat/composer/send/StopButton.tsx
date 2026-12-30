import { useRef } from 'react';
import { cn } from '@/lib/utils';
import { InputGroupButton } from '@/components/ui/input-group';
import { ComposerHint } from '../composer-card-context';
import { ROUND } from './SendButton';
import type { ComposerStop } from './use-stop';
import { useStopShortcut } from './use-stop-shortcut';

type Stop = Omit<ComposerStop, 'available' | 'count'> & { count?: number };

const StopSquare = () => (
  <svg viewBox="0 0 16 16" className="size-4" fill="currentColor" aria-hidden>
    <rect x="3.5" y="3.5" width="9" height="9" rx="2" />
  </svg>
);

export function StopButton({ stop, testId = 'chat-composer-cancel' }: { stop: Stop; testId?: string }) {
  const label = stop.stopping ? 'Stopping' : `Stop ${stop.target}`;
  return (
    <ComposerHint label={stop.stopping ? 'Stopping…' : label} shortcut="chat.stop">
      <InputGroupButton
        size="sm"
        type="button"
        data-testid={testId}
        data-stopping={stop.stopping || undefined}
        aria-label={label}
        busy={stop.stopping}
        onClick={(event) => stop.stop(event.currentTarget)}
        className={cn(
          ROUND,
          (stop.count ?? 1) > 1 && !stop.stopping && 'w-auto pr-3 pl-2 text-xs',
          stop.stopping
            ? 'border-input text-muted-foreground'
            : 'bg-crit text-primary-foreground hover:bg-crit/90 hover:text-primary-foreground dark:text-background',
        )}
      >
        {stop.stopping ? null : (stop.count ?? 1) > 1 ? (
          <span className="flex items-center gap-1.5">
            <StopSquare />
            <span>
              <span className="@max-[400px]/composer:hidden">Stop all </span>
              {stop.count}
            </span>
          </span>
        ) : (
          <StopSquare />
        )}
      </InputGroupButton>
    </ComposerHint>
  );
}

/** ⌘. for the composer `stop` belongs to, whether or not its Stop button shows. */
export function StopShortcut({ stop }: { stop: Stop }) {
  const anchor = useRef<HTMLSpanElement>(null);
  useStopShortcut(anchor, () => stop.stop(anchor.current), stop.running);
  return <span ref={anchor} hidden />;
}
