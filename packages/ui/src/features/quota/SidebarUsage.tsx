import { useState } from 'react';
import { ChevronDown, ChevronRight, RotateCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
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
  QUOTA_PROVIDERS,
  selectCollapsedUsageWindows,
  USAGE_WARNING_PERCENT,
  type UsageWindow,
} from './quota-format';

export function selectUsageWindow(items: readonly UsageWindow[]) {
  const short = items.find((item) => item.kind === 'session');
  const weekly = items.reduce<UsageWindow | undefined>((fullest, item) => {
    if (item.kind === 'session') return fullest;
    return !fullest || item.usedPercent > fullest.usedPercent ? item : fullest;
  }, undefined);
  if (weekly && weekly.usedPercent >= USAGE_WARNING_PERCENT && (short?.usedPercent ?? 0) <= weekly.usedPercent) {
    return weekly;
  }
  return short ?? weekly ?? items[0];
}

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
  const windowText = item.kind === 'session' ? '5-hour' : item.label;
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
  const windowText = item.kind === 'weekly-model' ? 'Weekly' : item.label;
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
      <summary className="cursor-pointer list-none rounded-md px-2 py-1.5 hover:bg-sidebar-accent focus-visible:focus-line-inset [&::-webkit-details-marker]:hidden">
        <ProviderSummaryRow id={id} label={label} item={selected} now={now} />
      </summary>
      <div
        aria-label={`${label} limits`}
        role="group"
        className="mx-2 my-1 grid gap-2 rounded-md border bg-popover p-2"
      >
        {items.map((item) => (
          <SubLimit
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
      size="icon-xs"
      data-testid="sidebar-usage-refresh"
      aria-label="Refresh usage"
      title="Refresh usage"
      className="ml-auto shrink-0 text-muted-foreground hover:bg-sidebar-accent hover:text-foreground"
      disabled={pending}
      onClick={refresh}
    >
      <RotateCw aria-hidden className={cn('size-3.5', pending && 'motion-safe:animate-spin')} />
    </Button>
  );
}

function UsageHeader({
  expanded,
  onToggle,
  collapsedItems,
  seeded,
  now,
}: {
  expanded: boolean;
  onToggle: () => void;
  collapsedItems: UsageWindow[];
  seeded: boolean;
  now: number;
}) {
  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        data-testid="sidebar-usage-toggle"
        aria-expanded={expanded}
        onClick={onToggle}
        className={cn(
          'flex min-w-0 cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-sm font-medium @container/usage hover:bg-sidebar-accent focus-visible:focus-line-inset',
          expanded ? 'text-foreground' : 'flex-1',
        )}
      >
        {expanded ? (
          <>
            <span>Usage</span>
            <ChevronDown aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
          </>
        ) : collapsedItems.length ? (
          <>
            <CollapsedUsage items={collapsedItems} now={now} />
            <ChevronRight aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
          </>
        ) : (
          <>
            <span className="text-muted-foreground">{seeded ? 'Usage unknown' : 'Loading usage'}</span>
            <ChevronRight aria-hidden className="ml-auto size-3.5 shrink-0 text-muted-foreground" />
          </>
        )}
      </button>
      {expanded && <RefreshUsageButton />}
    </div>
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
    <section
      data-testid="sidebar-usage"
      aria-label="Usage"
      className={cn('max-h-[45%] shrink-0 overflow-auto border-t px-2', expanded ? 'py-2' : 'py-1.5')}
    >
      <UsageHeader
        expanded={expanded}
        onToggle={() => setExpanded((open) => !open)}
        collapsedItems={collapsedItems}
        seeded={seeded}
        now={now}
      />
      <div hidden={!expanded} className="mt-1 grid gap-0.5">
        {!seeded && items.length === 0 && <p className="px-2 py-1 text-xs text-muted-foreground">Loading usage</p>}
        {(seeded || items.length > 0) &&
          QUOTA_PROVIDERS.map(({ id, label }) => (
            <ProviderUsage
              key={id}
              id={id}
              label={label}
              items={items.filter((item) => item.providerId === id)}
              now={now}
            />
          ))}
      </div>
    </section>
  );
}
