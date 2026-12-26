import { Hint } from '@/components/ui/hint';
import { FadeLabel } from '@/components/ui/fade-label';
import { QUOTA_PROVIDERS, visibleQuotaProviders } from '@qlan-ro/mainframe-client-core/side-band/quota';
import { useState } from 'react';
import { RotateCw, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverClose, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover';
import { Progress } from '@/components/ui/progress';
import { ProviderLogo } from '@/features/shared/ProviderLogo';
import { refreshQuota } from '@/lib/api/quota';
import { useNow } from '@/lib/use-now';
import { cn } from '@/lib/utils';
import { applyProviderQuota, useQuotaStore } from '@/store/quota';
import { CollapsedUsage } from './CollapsedUsage';
import {
  deriveUsageWindows,
  formatResetPhrase,
  formatUsedPercent,
  usagePace,
  USAGE_WARNING_PERCENT,
  selectCollapsedUsageWindows,
  type UsageWindow,
} from './quota-format';

function Limit({ item, now }: { item: UsageWindow; now: number }) {
  const { mark, forecast } = usagePace(item, now);
  const close = item.usedPercent >= USAGE_WARNING_PERCENT;
  return (
    <div className="grid grid-cols-[minmax(0,1.35fr)_minmax(2rem,1fr)_2.5rem_7rem] items-center gap-2 text-xs tabular-nums">
      <FadeLabel>{item.label}</FadeLabel>
      <span className="relative">
        <Progress
          aria-label={item.providerLabel + ' ' + item.label + ' usage'}
          value={item.usedPercent}
          className={cn(
            'h-1 bg-foreground/15',
            close ? '*:data-[slot=progress-indicator]:bg-warning' : '*:data-[slot=progress-indicator]:bg-foreground',
          )}
        />
        {mark != null && (
          <Hint label="Time elapsed">
            <span
              className="absolute -top-0.5 h-2 w-0.5 bg-foreground ring-1 ring-background"
              style={{ left: mark + '%' }}
            />
          </Hint>
        )}
      </span>
      <span className={cn('text-right', close && 'font-semibold text-warning')}>
        {formatUsedPercent(item.usedPercent)}%
      </span>
      <Hint label={forecast && formatResetPhrase(item.resetsAt, now)}>
        <span className={cn('text-right text-muted-foreground', forecast && 'text-warning')}>
          {forecast ?? formatResetPhrase(item.resetsAt, now)}
        </span>
      </Hint>
    </div>
  );
}

function ProviderUsage({ id, label, items, now }: { id: string; label: string; items: UsageWindow[]; now: number }) {
  return (
    <section className="grid gap-1.5 px-2 py-1.5" data-testid={'usage-provider-' + id}>
      <div className="flex items-center gap-2 text-sm">
        <ProviderLogo adapterId={id} muted testId={'usage-logo-' + id} className="size-4" />
        <strong className="font-medium">{label}</strong>
        <span className="text-xs text-muted-foreground">
          {!items.length ? 'Quota unknown' : items[0]?.stale ? 'Stale' : null}
        </span>
      </div>
      <div role="group" aria-label={label + ' limits'} className="grid gap-1.5">
        {items.map((item) => (
          <Limit key={item.key} item={item} now={now} />
        ))}
      </div>
    </section>
  );
}

function RefreshUsageButton() {
  const [pending, setPending] = useState(false);

  async function refresh() {
    setPending(true);
    await Promise.allSettled(
      QUOTA_PROVIDERS.map(async ({ id }) => {
        const quota = await refreshQuota(id);
        if (quota) applyProviderQuota(id, quota);
      }),
    );
    setPending(false);
  }

  return (
    <Hint label="Refresh usage">
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        data-testid="sidebar-usage-refresh"
        aria-label="Refresh usage"
        className="text-muted-foreground"
        disabled={pending}
        onClick={refresh}
      >
        <RotateCw aria-hidden className={cn('size-3.5', pending && 'motion-safe:animate-spin')} />
      </Button>
    </Hint>
  );
}

function UsageDetails({ items, seeded, now }: { items: UsageWindow[]; seeded: boolean; now: number }) {
  const byId = useQuotaStore((state) => state.byId);
  if (!seeded && items.length === 0) return <p className="px-2 py-1 text-xs text-muted-foreground">Loading usage</p>;
  return (
    <div className="grid gap-0.5">
      {visibleQuotaProviders(byId).map(({ id, label }) => (
        <ProviderUsage
          key={id}
          id={id}
          label={label}
          items={items.filter((item) => item.providerId === id)}
          now={now}
        />
      ))}
    </div>
  );
}

function pickerLimits(items: UsageWindow[]) {
  const highest = (group: UsageWindow[]) => group.sort((a, b) => b.usedPercent - a.usedPercent).slice(0, 1);
  return [
    ...highest(items.filter((item) => item.kind === 'session')),
    ...highest(items.filter((item) => item.kind !== 'session')),
  ];
}

export function UsagePill({ provider }: { provider?: string } = {}) {
  const now = useNow();
  const byId = useQuotaStore((state) => state.byId);
  const seeded = useQuotaStore((state) => state.seeded);
  const items = deriveUsageWindows(byId, now);
  const selected = selectCollapsedUsageWindows(items, now);
  const summary = provider ? pickerLimits(items.filter((item) => item.providerId === provider)) : selected;
  if (provider && !summary.length) return null;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          data-testid={provider ? 'picker-usage' : 'sidebar-usage'}
          className="@container/usage w-full justify-start px-1.5 font-normal"
        >
          {summary.length > 0 ? (
            <CollapsedUsage items={summary} picker={!!provider} now={now} />
          ) : (
            <FadeLabel className="text-meta text-muted-foreground">
              {seeded ? 'Usage unknown' : 'Loading usage'}
            </FadeLabel>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="start"
        aria-label="Usage"
        data-testid="sidebar-usage-details"
        className="max-h-(--radix-popover-content-available-height) w-96 max-w-[95vw] gap-1 overflow-auto p-1.5"
      >
        <div className="flex h-8 shrink-0 items-center gap-1 pl-2">
          <PopoverTitle className="flex-1">Usage</PopoverTitle>
          <RefreshUsageButton />
          <PopoverClose asChild>
            <Button variant="ghost" size="icon-xs" aria-label="Close" className="text-muted-foreground">
              <X className="size-3.5" />
            </Button>
          </PopoverClose>
        </div>
        <p className="px-2 text-xs text-muted-foreground">
          The mark shows time elapsed. Estimates use your average pace.
        </p>
        <UsageDetails items={items} seeded={seeded} now={now} />
      </PopoverContent>
    </Popover>
  );
}
