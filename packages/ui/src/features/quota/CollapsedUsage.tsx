import { ProviderLogo } from '@/features/shared/ProviderLogo';
import { cn } from '@/lib/utils';
import {
  formatUsedPercent,
  formatRelativeReset,
  formatResetPhrase,
  usagePace,
  USAGE_WARNING_PERCENT,
  type UsageWindow,
} from './quota-format';

export function CollapsedUsage({ items, now, picker }: { items: UsageWindow[]; now: number; picker: boolean }) {
  const fullest = items.reduce((a, b) => (a.usedPercent >= b.usedPercent ? a : b));
  const forecast = items.map((item) => usagePace(item, now).forecast).find(Boolean);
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
  return (
    <span title={label} className="flex min-w-0 flex-1 items-center gap-1.5 text-xs tabular-nums">
      <span className="sr-only">{label}</span>
      {items.map((item) => (
        <span
          key={item.key}
          aria-hidden
          className={cn(
            'flex min-w-0 items-center gap-0.5',
            item.usedPercent >= USAGE_WARNING_PERCENT && 'font-semibold text-warning',
          )}
        >
          {picker ? (
            <span className="truncate">{item.label} </span>
          ) : (
            <ProviderLogo adapterId={item.providerId} muted className="size-3.5 shrink-0" />
          )}
          {formatUsedPercent(item.usedPercent)}%{picker && ' used'}
        </span>
      ))}
      {!picker && (
        <span aria-hidden className={cn('ml-auto truncate text-muted-foreground', forecast && 'text-warning')}>
          {forecast ?? formatRelativeReset(fullest.resetsAt, now)}
        </span>
      )}
    </span>
  );
}
