import { FadeLabel } from '@/components/ui/fade-label';
import { Progress } from '@/components/ui/progress';
import { ProviderLogo } from '@/features/shared/ProviderLogo';
import { cn } from '@/lib/utils';
import {
  formatUsedPercent,
  formatRelativeReset,
  formatResetPhrase,
  soonestForecast,
  usagePace,
  USAGE_WARNING_PERCENT,
  type UsageWindow,
} from './quota-format';

export function CollapsedUsage({ items, now, picker }: { items: UsageWindow[]; now: number; picker: boolean }) {
  const fullest = items.reduce((a, b) => (a.usedPercent >= b.usedPercent ? a : b));
  const forecast = soonestForecast(items, now)?.forecast;
  const label = items
    .map((item) =>
      [
        item.providerLabel,
        formatUsedPercent(item.usedPercent) + '%',
        item.label,
        formatResetPhrase(item.resetsAt, now),
        item.stale && 'Stale',
        usagePace(item, now).forecast,
      ]
        .filter(Boolean)
        .join(' '),
    )
    .join(', ');
  if (picker) return <PickerUsage items={items} label={label} />;
  return (
    <span
      title={label}
      className="flex min-w-0 flex-1 items-center gap-1.5 text-xs tabular-nums @max-[10rem]/usage:gap-0.5"
    >
      <span className="sr-only">{label}</span>
      {items.map((item) => (
        <span
          key={item.key}
          aria-hidden
          className={cn(
            'flex shrink-0 items-center gap-0.5',
            (item.usedPercent >= USAGE_WARNING_PERCENT || usagePace(item, now).forecast) &&
              'font-semibold text-warning',
          )}
        >
          <ProviderLogo adapterId={item.providerId} muted className="size-3.5 shrink-0 @max-[10rem]/usage:size-3" />
          {formatUsedPercent(item.usedPercent)}%
        </span>
      ))}

      <span
        aria-hidden
        className={cn('ml-auto truncate text-muted-foreground @max-[13rem]/usage:hidden', forecast && 'text-warning')}
      >
        {forecast ?? formatRelativeReset(fullest.resetsAt, now)}
      </span>
    </span>
  );
}

function PickerUsage({ items, label }: { items: UsageWindow[]; label: string }) {
  return (
    <span
      title={label}
      className="flex min-w-0 flex-1 items-center gap-3 text-xs @max-[17rem]/usage:gap-1 tabular-nums"
    >
      <span className="sr-only">{label}</span>
      {items.map((item) => (
        <span key={item.key} aria-hidden className="flex min-w-0 flex-1 items-center gap-1">
          <FadeLabel>{item.label}</FadeLabel>
          <Progress
            value={item.usedPercent}
            className={cn(
              'h-1 min-w-5 flex-1 @max-[17rem]/usage:hidden bg-foreground/15',
              item.usedPercent >= USAGE_WARNING_PERCENT
                ? '*:data-[slot=progress-indicator]:bg-warning'
                : '*:data-[slot=progress-indicator]:bg-foreground',
            )}
          />
          <span>
            {formatUsedPercent(item.usedPercent)}%<span className="@max-[17rem]/usage:hidden"> used</span>
          </span>
        </span>
      ))}
    </span>
  );
}
