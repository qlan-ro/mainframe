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
  selectUsageWindow,
  selectCollapsedUsageWindows,
  type UsageWindow,
} from './quota-format';

function LimitMetaRow({
  windowText,
  resetsAt,
  stale,
  now,
}: {
  windowText: string;
  resetsAt: number | null;
  stale: boolean;
  now: number;
}) {
  const reset = formatResetPhrase(resetsAt, now);
  return (
    <span className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
      <span className="min-w-0 truncate">{stale ? `${windowText} · Stale` : windowText}</span>
      {reset && <span className="shrink-0">{reset}</span>}
    </span>
  );
}

function SubLimit({ item, label, now }: { item: UsageWindow; label: string; now: number }) {
  const windowText = item.pool ? (item.kind === 'session' ? '5-hour' : 'Weekly') : item.label;
  return (
    <div className="grid gap-1 text-xs tabular-nums">
      <div className="flex items-center gap-2">
        <span className="shrink-0 text-foreground">{label}</span>
        <Progress
          aria-label={`${label} ${windowText} usage`}
          value={item.usedPercent}
          className="h-1 flex-1 bg-foreground/15 *:data-[slot=progress-indicator]:bg-muted-foreground"
        />
        <span className="shrink-0 text-right font-medium text-foreground">{formatUsedPercent(item.usedPercent)}%</span>
      </div>
      <LimitMetaRow windowText={windowText} resetsAt={item.resetsAt} stale={item.stale} now={now} />
    </div>
  );
}

function ProviderSummaryRow({ id, label, item, now }: { id: string; label: string; item: UsageWindow; now: number }) {
  const windowText = !item.pool && item.kind === 'weekly-model' ? 'Weekly' : item.label;
  return (
    <span className="grid grid-cols-[auto_1fr] items-start gap-x-2.5 text-sm tabular-nums">
      <ProviderLogo
        adapterId={id}
        muted
        testId={`usage-logo-${id}`}
        className="mt-0.5 size-5 shrink-0 text-foreground"
      />
      <span className="grid min-w-0 gap-0.5">
        <span className="grid grid-cols-[3.25rem_1fr_2.5rem] items-center gap-2">
          <span className="truncate font-medium text-foreground">{label}</span>
          <Progress
            aria-label={`${label} ${windowText} usage`}
            value={item.usedPercent}
            className="h-1 min-w-6 bg-foreground/15 *:data-[slot=progress-indicator]:bg-foreground"
          />
          <span className="text-right font-medium text-foreground">{formatUsedPercent(item.usedPercent)}%</span>
        </span>
        <LimitMetaRow windowText={windowText} resetsAt={item.resetsAt} stale={item.stale} now={now} />
      </span>
    </span>
  );
}

function ProviderUsage({ id, label, items, now }: { id: string; label: string; items: UsageWindow[]; now: number }) {
  const selected = selectUsageWindow(items);
  if (!selected) {
    return (
      <p className="grid grid-cols-[auto_1fr] items-center gap-x-2.5 px-2 py-1.5 text-sm">
        <ProviderLogo
          adapterId={id}
          muted
          testId={`usage-logo-${id}`}
          className="size-5 shrink-0 text-muted-foreground"
        />
        <span className="flex min-w-0 items-center justify-between gap-2">
          <span className="font-medium text-foreground">{label}</span>
          <span className="text-xs text-muted-foreground">Quota unknown</span>
        </span>
      </p>
    );
  }
  return (
    <details data-testid={`usage-provider-${selected.providerId}`}>
      <summary className="cursor-pointer list-none rounded-md px-2 py-1.5 hover:bg-accent focus-visible:focus-line-inset [&::-webkit-details-marker]:hidden">
        <ProviderSummaryRow id={id} label={label} item={selected} now={now} />
      </summary>
      <div aria-label={`${label} limits`} role="group" className="mb-1 grid gap-2 py-1 pr-2 pl-9.5">
        {items.map((item) => (
          <SubLimit
            key={item.key}
            item={item}
            label={item.pool ?? (item.kind === 'session' ? 'Short' : item.kind === 'weekly' ? 'Weekly total' : 'Model')}
            now={now}
          />
        ))}
      </div>
    </details>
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
    <Button
      type="button"
      variant="ghost"
      size="icon-xs"
      data-testid="sidebar-usage-refresh"
      aria-label="Refresh usage"
      title="Refresh usage"
      className="text-muted-foreground"
      disabled={pending}
      onClick={refresh}
    >
      <RotateCw aria-hidden className={cn('size-3.5', pending && 'motion-safe:animate-spin')} />
    </Button>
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

/** One rolling line in the sidebar's footer; every provider's limits open above it. */
export function UsagePill() {
  const now = useNow();
  const byId = useQuotaStore((state) => state.byId);
  const seeded = useQuotaStore((state) => state.seeded);
  const items = deriveUsageWindows(byId, now);
  const rolling = selectCollapsedUsageWindows(items);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          data-testid="sidebar-usage"
          className="@container/usage w-full justify-start px-1.5 font-normal"
        >
          {rolling.length > 0 ? (
            <CollapsedUsage items={rolling} now={now} />
          ) : (
            <span className="truncate text-meta text-muted-foreground">
              {seeded ? 'Usage unknown' : 'Loading usage'}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="start"
        aria-label="Usage"
        data-testid="sidebar-usage-details"
        className="max-h-(--radix-popover-content-available-height) w-75 gap-1 overflow-auto p-1.5"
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
        <UsageDetails items={items} seeded={seeded} now={now} />
      </PopoverContent>
    </Popover>
  );
}
