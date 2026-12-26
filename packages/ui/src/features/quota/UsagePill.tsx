import { Hint } from '@/components/ui/hint';
import { FadeLabel } from '@/components/ui/fade-label';
import { QUOTA_PROVIDERS } from '@qlan-ro/mainframe-client-core/side-band/quota';
import { useState } from 'react';
import { RotateCw, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverClose, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover';
import { refreshQuota } from '@/lib/api/quota';
import { useNow } from '@/lib/use-now';
import { cn } from '@/lib/utils';
import { applyProviderQuota, useQuotaStore } from '@/store/quota';
import { CollapsedUsage } from './CollapsedUsage';
import { UsageDetails } from './UsageDetails';
import { deriveUsageWindows, selectCollapsedUsageWindows, usageNote, type UsageWindow } from './quota-format';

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
      <Hint label={provider ? null : (usageNote(summary, now)?.hint ?? 'Usage')}>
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
      </Hint>
      <PopoverContent
        side="top"
        align="start"
        aria-label="Usage"
        data-testid="sidebar-usage-details"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement).focus();
        }}
        className="max-h-(--radix-popover-content-available-height) w-88 max-w-[95vw] gap-1 overflow-auto p-1.5"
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
