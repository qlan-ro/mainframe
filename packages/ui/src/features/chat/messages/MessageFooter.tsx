import { TouchFooter } from './TouchFooter';
/**
 * The line under a message (T1b): its time beside Copy, Fork and More. It shows
 * on hover or keyboard focus and keeps its height, so nothing moves. The
 * tooltip has the full date, and for an agent's reply what it took.
 */
import { useContext } from 'react';
import { NativeMessageActions } from './native-message-actions';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { formatClock } from '@/lib/format-clock';
import { cn } from '@/lib/utils';
import { formatTurnDuration } from '../format-step';
import { useMessageId, useMessageSelector } from '../view-model/message-data';
import { MessageActionBar } from './MessageActionBar';
import { useTurnSelector } from './turn/turn-context';

function formatCostUsd(usd: number): string {
  if (usd < 0.0001) return '<$0.0001';
  if (usd < 0.01) return `$${usd.toFixed(4)}`;
  return `$${usd.toFixed(3)}`;
}

/** What the turn the message is in took and cost, as the daemon read it of the whole turn. */
function useTook(): { totalMs?: number; cost?: number } {
  const id = useMessageId();
  const turn = useTurnSelector(({ model }) => {
    const key = model.slices.get(id)?.turnKey;
    return key === undefined ? undefined : model.turns.get(key);
  }, undefined);
  return { totalMs: turn?.durationMs, cost: turn?.costUsd };
}

function TimeDetail({ createdAt, totalMs, cost }: { createdAt: Date; totalMs?: number; cost?: number }) {
  const date = createdAt.toLocaleString([], {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
  return (
    <>
      <span>{date}</span>
      {totalMs !== undefined && totalMs > 0 && <span>Took {formatTurnDuration(totalMs)}</span>}
      {cost !== undefined && <span>Cost {formatCostUsd(cost)}</span>}
    </>
  );
}

export function MessageTime({ user = false }: { user?: boolean }) {
  const createdAt = useMessageSelector((message) => message.createdAt as Date | undefined);
  const { totalMs, cost } = useTook();
  if (!createdAt) return null;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <time
          dateTime={createdAt.toISOString()}
          data-testid="chat-message-timestamp"
          // The date, duration and cost are in its tooltip, which focus opens too.
          tabIndex={0}
          className={cn(
            'rounded-md mf-tr-clock text-(--mf-tr-muted) tabular-nums focus-visible:focus-line',
            user ? 'pr-0.5 pl-1.5' : 'pr-1.5 pl-0.5',
          )}
        >
          {formatClock(createdAt)}
        </time>
      </TooltipTrigger>
      <TooltipContent data-testid="chat-message-time-detail" className="flex-col items-start gap-0.5">
        <TimeDetail createdAt={createdAt} totalMs={totalMs} cost={cost} />
      </TooltipContent>
    </Tooltip>
  );
}

export function MessageFooter({ user = false, hideTime = false }: { user?: boolean; hideTime?: boolean }) {
  const touch = useContext(NativeMessageActions) !== null;
  if (touch)
    return hideTime ? null : (
      <TouchFooter user={user}>
        {!user && <MessageTime />}
        <MessageActionBar user={user} />
        {user && <MessageTime user />}
      </TouchFooter>
    );
  return (
    <div
      data-testid="chat-message-footer"
      className={cn('mt-1 flex items-center gap-0.5 empty:hidden', 'mf-tr-footer h-6', user && 'justify-end')}
    >
      {!user && !hideTime && <MessageTime />}
      <MessageActionBar user={user} />
      {user && <MessageTime user />}
    </div>
  );
}
