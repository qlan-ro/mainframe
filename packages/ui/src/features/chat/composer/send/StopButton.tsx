import { useRef } from 'react';
import { Loader2Icon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { InputGroupButton } from '@/components/ui/input-group';
import { ComposerHint } from '../composer-card-context';
import { FILLED, ROUND } from './SendButton';
import type { ComposerStop } from './use-stop';
import { useStopShortcut } from './use-stop-shortcut';

type Stop = Omit<ComposerStop, 'available' | 'count'> & { count?: number };

export function StopButton({ stop, testId = 'chat-composer-cancel' }: { stop: Stop; testId?: string }) {
  const label = stop.stopping ? 'Stopping' : `Stop ${stop.target}`;
  return (
    <ComposerHint label={stop.stopping ? 'Stopping…' : `${label} ⌘.`}>
      <InputGroupButton
        size="sm"
        type="button"
        data-testid={testId}
        data-stopping={stop.stopping || undefined}
        aria-label={label}
        disabled={stop.stopping}
        onClick={(event) => stop.stop(event.currentTarget)}
        className={cn(
          ROUND,
          (stop.count ?? 1) > 1 && !stop.stopping && 'w-auto px-3 text-xs',
          stop.stopping ? 'border-input text-muted-foreground' : FILLED,
        )}
      >
        {stop.stopping ? (
          <Loader2Icon className="size-4 animate-spin motion-reduce:animate-none" />
        ) : (stop.count ?? 1) > 1 ? (
          <span>
            <span className="@max-[400px]/composer:hidden">Stop all </span>
            {stop.count}
          </span>
        ) : (
          <svg viewBox="0 0 16 16" className="size-4" fill="currentColor" aria-hidden>
            <rect x="3.5" y="3.5" width="9" height="9" rx="2" />
          </svg>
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
