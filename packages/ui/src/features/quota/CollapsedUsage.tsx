import { FadeLabel } from '@/components/ui/fade-label';
import { Progress } from '@/components/ui/progress';
import { ProviderLogo } from '@/features/shared/ProviderLogo';
import { cn } from '@/lib/utils';
import {
  formatUsedPercent,
  formatResetPhrase,
  usageNote,
  usagePace,
  USAGE_WARNING_PERCENT,
  type UsageWindow,
} from './quota-format';

export function CollapsedUsage({ items, now, picker }: { items: UsageWindow[]; now: number; picker: boolean }) {
  const note = usageNote(items, now);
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
    <span className="flex min-w-0 flex-1 items-center gap-1.5 text-xs tabular-nums @max-[10rem]/usage:gap-0.5">
      <span className="sr-only">{label}</span>
      {items.map((item) => (
        <span key={item.key} aria-hidden className="flex min-w-0 shrink-0 items-center gap-0.5">
          <ProviderLogo adapterId={item.providerId} muted className="size-3.5 shrink-0 @max-[10rem]/usage:size-3" />
          <span
            className={cn(
              (item.usedPercent >= USAGE_WARNING_PERCENT || usagePace(item, now).forecast) &&
                'font-semibold text-warning',
            )}
          >
            {formatUsedPercent(item.usedPercent)}%
          </span>
          {note?.key === item.key && (
            <span
              className={cn(
                'ml-1 overflow-hidden whitespace-nowrap text-muted-foreground @max-[13rem]/usage:hidden',
                note.warning && 'text-warning',
              )}
            >
              {note.text}
            </span>
          )}
        </span>
      ))}
    </span>
  );
}

/** Which limit each figure in the footer is, in words. */
export function UsageHint({ items, now }: { items: UsageWindow[]; now: number }) {
  if (!items.length) return 'Usage';
  const note = usageNote(items, now);
  return (
    <span className="grid grid-cols-[auto_auto] gap-x-4 gap-y-0.5 whitespace-nowrap tabular-nums">
      {items.map((item) => (
        <span key={item.key} className="col-span-full grid grid-cols-subgrid">
          <span>
            {item.providerLabel} · {item.label}
            {item.stale && ' · Stale'}
          </span>
          <span className="text-right">{formatUsedPercent(item.usedPercent)}%</span>
          {note?.key === item.key && (
            <span className="col-span-full opacity-70">
              {note.warning ? `${note.text} at this pace` : formatResetPhrase(item.resetsAt, now)}
            </span>
          )}
        </span>
      ))}
    </span>
  );
}

function PickerUsage({ items, label }: { items: UsageWindow[]; label: string }) {
  return (
    <span className="flex min-w-0 flex-1 items-center gap-3 text-xs @max-[17rem]/usage:gap-1 tabular-nums">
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
