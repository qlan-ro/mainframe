import { useEffect, useState } from 'react';
import { Progress } from '@/components/ui/progress';
import { cn } from '@/lib/utils';
import { formatRelativeReset, formatUsedPercent, type UsageWindow } from './quota-format';

function useRotation(count: number, paused: boolean) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (paused || count < 2) return;
    const timer = setInterval(() => setStep((current) => current + 1), 5_000);
    return () => clearInterval(timer);
  }, [count, paused]);
  return step;
}

function UsageLine({ item, now }: { item: UsageWindow; now: number }) {
  const { usedPercent, providerLabel, label } = item;
  const tone = usedPercent >= 90 ? 'text-destructive' : usedPercent >= 75 ? 'text-warning' : 'text-foreground';
  return (
    <span className="flex h-5 min-w-0 items-center gap-1.5 whitespace-nowrap text-meta tabular-nums @max-[15rem]/usage:gap-1 @max-[15rem]/usage:text-xs">
      <span className="shrink-0">{providerLabel}</span>
      <span className="size-0.75 shrink-0 rounded-full bg-muted-foreground" />
      <span className="min-w-0 truncate text-muted-foreground">
        <span className="@max-[15rem]/usage:hidden">{label}</span>
        <span className="hidden @max-[15rem]/usage:inline">{item.compactLabel}</span>
      </span>
      <Progress
        value={usedPercent}
        className={cn(
          'h-1 min-w-6 flex-1 bg-foreground/15 *:data-[slot=progress-indicator]:bg-current',
          usedPercent >= 75 ? tone : 'text-muted-foreground',
        )}
      />
      <span className={cn('shrink-0 font-semibold', tone)}>{formatUsedPercent(usedPercent)}%</span>
      <span className="shrink-0 text-muted-foreground">{formatRelativeReset(item.resetsAt, now) ?? '—'}</span>
    </span>
  );
}

export function CollapsedUsage({ items, now }: { items: UsageWindow[]; now: number }) {
  const [paused, setPaused] = useState(false);
  const step = useRotation(items.length, paused);
  const index = step % items.length;
  const item = items[index]!;
  const previous = step > 0 && items.length > 1 ? items[(step - 1) % items.length] : undefined;
  const reset = formatRelativeReset(item.resetsAt, now);
  const value = `${item.providerLabel} ${item.label} ${formatUsedPercent(item.usedPercent)}%`;
  const description = `${value}${reset ? `, resets in ${reset}` : ''}${item.stale ? ', stale' : ''}`;
  return (
    <span
      className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden"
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
