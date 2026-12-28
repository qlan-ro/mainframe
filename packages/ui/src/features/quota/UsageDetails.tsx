import { visibleQuotaProviders } from '@qlan-ro/mainframe-client-core/side-band/quota';
import { FadeLabel } from '@/components/ui/fade-label';
import { Hint } from '@/components/ui/hint';
import { Progress } from '@/components/ui/progress';
import { StateRow } from '@/features/shared/StateRow';
import { ProviderLogo } from '@/features/shared/ProviderLogo';
import { cn } from '@/lib/utils';
import { useQuotaStore } from '@/store/quota';
import {
  formatRelativeReset,
  formatUsedPercent,
  usagePace,
  USAGE_WARNING_PERCENT,
  type UsageWindow,
} from './quota-format';

const COLUMNS = 'grid grid-cols-[minmax(0,1fr)_5rem_2.5rem_4rem] items-center gap-x-2 text-xs tabular-nums';

function LimitBar({ item, mark, close }: { item: UsageWindow; mark?: number; close: boolean }) {
  return (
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
  );
}

function Limit({ item, now }: { item: UsageWindow; now: number }) {
  const { mark, forecast } = usagePace(item, now);
  const close = item.usedPercent >= USAGE_WARNING_PERCENT;
  const reset = formatRelativeReset(item.resetsAt, now);
  return (
    <div className={COLUMNS}>
      <FadeLabel className="text-muted-foreground">
        {item.pool ? item.label.replace(` · ${item.pool}`, '') : item.label}
      </FadeLabel>
      <LimitBar item={item} mark={mark} close={close} />
      <span className={cn('text-right font-medium', close && 'font-semibold text-warning')}>
        {formatUsedPercent(item.usedPercent)}%
      </span>
      <span className="text-right text-muted-foreground">{reset}</span>
      {forecast && <span className="col-span-full text-warning">{forecast} at this pace</span>}
    </div>
  );
}

interface GroupProps {
  label: string;
  items: UsageWindow[];
  now: number;
  /** The first group with limits names the columns for all of them. */
  columns: boolean;
}

function LimitGroup({ label, items, now, columns }: GroupProps) {
  const pool = items[0]?.pool;
  return (
    <div role="group" aria-label={[label, pool, 'limits'].filter(Boolean).join(' ')} className="grid gap-1.5">
      <div className={cn(COLUMNS, 'items-baseline')}>
        <FadeLabel className={cn('text-sm', columns ? 'col-span-2' : 'col-span-full')}>
          <strong className="font-medium">{label}</strong>
          {pool && <span className="text-muted-foreground"> · {pool}</span>}
          <span className="ml-2 text-xs text-muted-foreground">
            {!items.length ? 'Quota unknown' : items[0]?.stale ? 'Stale' : null}
          </span>
        </FadeLabel>
        {columns && (
          <>
            <span className="text-right text-muted-foreground">Used</span>
            <span className="text-right text-muted-foreground">Resets in</span>
          </>
        )}
      </div>
      {items.map((item) => (
        <Limit key={item.key} item={item} now={now} />
      ))}
    </div>
  );
}

function byPool(items: UsageWindow[]): UsageWindow[][] {
  const groups = new Map<string | undefined, UsageWindow[]>();
  for (const item of items) groups.set(item.pool, [...(groups.get(item.pool) ?? []), item]);
  return groups.size ? [...groups.values()] : [[]];
}

export function UsageDetails({ items, seeded, now }: { items: UsageWindow[]; seeded: boolean; now: number }) {
  const byId = useQuotaStore((state) => state.byId);
  if (!seeded && items.length === 0)
    return (
      <div className="px-2">
        <StateRow state="loading" message="Loading usage…" onRetry={null} />
      </div>
    );
  return (
    <div className="grid gap-0.5">
      {visibleQuotaProviders(byId).map(({ id, label }) => (
        <section key={id} className="flex gap-2 px-2 py-1.5" data-testid={'usage-provider-' + id}>
          <ProviderLogo adapterId={id} muted testId={'usage-logo-' + id} className="mt-0.5 size-4" />
          <div className="grid flex-1 gap-3">
            {byPool(items.filter((item) => item.providerId === id)).map((group) => (
              <LimitGroup
                key={group[0]?.pool ?? id}
                label={label}
                items={group}
                now={now}
                columns={!!group[0] && group[0] === items[0]}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
