import { useState } from 'react';
import { CollapsedUsage } from './CollapsedUsage';
import { Button } from '@/components/ui/button';
import { refreshQuota } from '@/lib/api/quota';
import { ChevronRight } from 'lucide-react';
import { Progress } from '@/components/ui/progress';
import { useNow } from '@/lib/use-now';
import { applyProviderQuota, useQuotaStore } from '@/store/quota';
import {
  deriveUsageWindows,
  formatRelativeReset,
  formatUsedPercent,
  QUOTA_PROVIDERS,
  selectCollapsedUsageWindows,
  type UsageWindow,
} from './quota-format';

export function selectUsageWindow(items: readonly UsageWindow[]) {
  const short = items.find((item) => item.kind === 'session');
  const weekly = items.reduce<UsageWindow | undefined>((fullest, item) => {
    if (item.kind === 'session') return fullest;
    return !fullest || item.usedPercent > fullest.usedPercent ? item : fullest;
  }, undefined);
  if (weekly && weekly.usedPercent >= 80 && (short?.usedPercent ?? 0) <= weekly.usedPercent) return weekly;
  return short ?? weekly ?? items[0];
}

function Limit({
  item,
  label,
  now,
  window = item.kind === 'session' ? '5h' : item.label,
}: {
  item: UsageWindow;
  label: string;
  now: number;
  window?: string;
}) {
  return (
    <span className="grid grid-cols-[1fr_auto_auto] items-center gap-x-2 gap-y-1 text-xs tabular-nums">
      <span>{label}</span>
      <span className="text-muted-foreground">{window}</span>
      <span>{formatUsedPercent(item.usedPercent)}%</span>
      <span className="col-span-3 flex items-center gap-2 text-muted-foreground">
        <Progress
          aria-label={`${label} ${window} usage`}
          value={item.usedPercent}
          className="h-1 flex-1 bg-border *:data-[slot=progress-indicator]:bg-muted-foreground"
        />
        {formatRelativeReset(item.resetsAt, now) ?? '—'}
        {item.stale && <span>Stale</span>}
      </span>
    </span>
  );
}

function ProviderUsage({ label, items, now }: { label: string; items: UsageWindow[]; now: number }) {
  const selected = selectUsageWindow(items);
  if (!selected) {
    return (
      <p className="flex justify-between gap-2 px-2 py-1 text-xs">
        <span>{label}</span>
        <span className="text-muted-foreground">Quota unknown</span>
      </p>
    );
  }
  return (
    <details data-testid={`usage-provider-${selected.providerId}`}>
      <summary className="cursor-pointer list-none rounded-md px-2 py-1 hover:bg-sidebar-accent [&::-webkit-details-marker]:hidden">
        <Limit
          item={selected}
          label={label}
          now={now}
          window={selected.kind === 'weekly-model' ? 'Weekly' : undefined}
        />
      </summary>
      <div
        aria-label={`${label} limits`}
        role="group"
        className="mx-2 my-1 grid gap-2 rounded-md border bg-popover p-2"
      >
        {items.map((item) => (
          <Limit
            key={item.key}
            item={item}
            label={item.kind === 'session' ? 'Short' : item.kind === 'weekly' ? 'Weekly total' : 'Model'}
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
      size="sm"
      className="text-muted-foreground"
      disabled={pending}
      onClick={refresh}
    >
      Refresh usage
    </Button>
  );
}

export function SidebarUsage() {
  const [expanded, setExpanded] = useState(true);
  const now = useNow();
  const byId = useQuotaStore((state) => state.byId);
  const seeded = useQuotaStore((state) => state.seeded);
  const items = deriveUsageWindows(byId, now);
  const collapsedItems = selectCollapsedUsageWindows(items);
  return (
    <details
      data-testid="sidebar-usage"
      open={expanded}
      onToggle={(event) => setExpanded(event.currentTarget.open)}
      className="group/usage max-h-[45%] shrink-0 overflow-auto border-t px-2 pb-1"
    >
      <summary
        data-testid="sidebar-usage-toggle"
        className="flex cursor-pointer list-none items-center gap-1 rounded-md px-2 py-1 text-sm font-medium @container/usage hover:bg-sidebar-accent focus-visible:focus-line-inset [&::-webkit-details-marker]:hidden"
      >
        {expanded ? (
          'Usage'
        ) : collapsedItems.length ? (
          <CollapsedUsage items={collapsedItems} now={now} />
        ) : (
          <span className="text-muted-foreground">{seeded ? 'Usage unknown' : 'Loading usage'}</span>
        )}
        <ChevronRight aria-hidden className="size-4 shrink-0 group-open/usage:rotate-90" />
      </summary>
      {!seeded && items.length === 0 && <p className="px-2 text-xs text-muted-foreground">Loading usage</p>}
      {(seeded || items.length > 0) &&
        QUOTA_PROVIDERS.map(({ id, label }) => (
          <ProviderUsage key={id} label={label} items={items.filter((item) => item.providerId === id)} now={now} />
        ))}
      <RefreshUsageButton />
    </details>
  );
}
