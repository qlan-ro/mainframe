import { useEffect, useState } from 'react';
import { Progress } from '@/components/ui/progress';
import { cn } from '@/lib/utils';
import {
  formatRelativeReset,
  formatUsedPercent,
  USAGE_CRITICAL_PERCENT,
  USAGE_WARNING_PERCENT,
  type UsageWindow,
} from './quota-format';

function useRotation(rotationKey: string, count: number, paused: boolean) {
  const [state, setState] = useState({ key: rotationKey, step: 0 });
  useEffect(() => {
    if (paused || count < 2) return;
    const timer = setInterval(
      () => setState((current) => ({ key: rotationKey, step: current.key === rotationKey ? current.step + 1 : 1 })),
      5_000,
    );
    return () => clearInterval(timer);
  }, [rotationKey, count, paused]);
  return state.key === rotationKey ? state.step : 0;
}

function UsageLine({ item, now }: { item: UsageWindow; now: number }) {
  const { usedPercent, providerLabel } = item;
  const tone =
    usedPercent >= USAGE_CRITICAL_PERCENT
      ? 'text-destructive'
      : usedPercent >= USAGE_WARNING_PERCENT
        ? 'text-warning'
        : 'text-foreground';
  return (
    <span className="flex h-5 min-w-0 items-center gap-1 whitespace-nowrap text-meta tabular-nums @max-[12.5rem]/usage:text-xs">
      <span className="shrink-0">{providerLabel}</span>
      <span className="size-0.75 shrink-0 rounded-full bg-muted-foreground @max-[12.5rem]/usage:hidden" />
      <span className="min-w-0 truncate text-muted-foreground">
        <span className="@max-[12.5rem]/usage:hidden">{item.pool ? item.compactLabel : item.label}</span>
        <span className="hidden @max-[12.5rem]/usage:inline">{item.compactLabel}</span>
      </span>
      <Progress
        value={usedPercent}
        className={cn(
          'h-1 min-w-4 flex-1 basis-0 bg-foreground/15 *:data-[slot=progress-indicator]:bg-current',
          usedPercent >= USAGE_WARNING_PERCENT ? tone : 'text-muted-foreground',
        )}
      />
      <span className={cn('shrink-0 font-semibold', tone)}>{formatUsedPercent(usedPercent)}%</span>
      <span className="shrink-0 text-muted-foreground">{formatRelativeReset(item.resetsAt, now) ?? '—'}</span>
    </span>
  );
}

export function CollapsedUsage({ items, now }: { items: UsageWindow[]; now: number }) {
  const [paused, setPaused] = useState(false);
  const rotationKey = items.map((window) => window.key).join('|');
  const step = useRotation(rotationKey, items.length, paused);
  const index = step % items.length;
  const item = items[index]!;
  const previous = step > 0 && items.length > 1 ? items[(step - 1) % items.length] : undefined;
  const reset = formatRelativeReset(item.resetsAt, now);
  const value = `${item.providerLabel} ${item.label} ${formatUsedPercent(item.usedPercent)}%`;
  const description = `${value}${reset ? `, resets in ${reset}` : ''}${item.stale ? ', stale' : ''}`;
  return (
    <span
      className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden"
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      title={description}
    >
      <span className="sr-only">Usage, {description}</span>
      <span
        aria-hidden
        key={item.key}
        className={cn(
          'relative min-w-0 flex-1',
          previous && 'motion-safe:animate-in motion-safe:slide-in-from-bottom-full duration-300 ease-out',
        )}
      >
        {previous && (
          <span className="absolute inset-x-0 bottom-full">
            <UsageLine item={previous} now={now} />
          </span>
        )}
        <UsageLine item={item} now={now} />
      </span>
      {items.length > 1 && (
        <span aria-hidden className="flex h-5 shrink-0 flex-col justify-center gap-px">
          {items.map((window, i) => (
            <span
              key={window.key}
              className={cn('size-0.75 rounded-full', i === index ? 'bg-foreground' : 'bg-muted-foreground/50')}
            />
          ))}
        </span>
      )}
    </span>
  );
}
