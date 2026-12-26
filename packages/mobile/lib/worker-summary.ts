import { visibleQuotaProviders } from '@qlan-ro/mainframe-client-core/side-band/quota';
import type { ProviderCliStatus, ProviderQuota } from '@qlan-ro/mainframe-types';
import { MV_ADAPTERS } from '../theme/tokens';
import { formatUsedPercent, trustedWindows } from './quota-format';

/** The plan limit closest to its end, on one line. */
export function usageSummary(byId: Record<string, ProviderQuota>, now: number): string {
  const used = visibleQuotaProviders(byId).flatMap(({ id, label }) => {
    const quota = byId[id];
    return quota ? trustedWindows(quota, now).map(({ usedPercent }) => ({ label, usedPercent })) : [];
  });
  const [top] = used.sort((a, b) => b.usedPercent - a.usedPercent);
  return top ? `${top.label} ${formatUsedPercent(top.usedPercent)}% used` : 'Unknown';
}

const nameOf = ({ adapterId }: ProviderCliStatus) => MV_ADAPTERS[adapterId]?.label ?? adapterId;

export function updatesSummary(statuses: ProviderCliStatus[]): string {
  const running = statuses.find(({ update }) => update?.state === 'running');
  if (running) return `Updating ${nameOf(running)}…`;
  const [ready, ...more] = statuses.filter(({ updateAvailable }) => updateAvailable);
  if (ready)
    return more.length ? `${more.length + 1} ready` : `${nameOf(ready)} ${ready.latestVersion ?? 'update'} ready`;
  if (statuses.some(({ checkFailed }) => checkFailed)) return 'Couldn’t check';
  return statuses.every(({ latestVersion }) => latestVersion) ? 'Up to date' : 'Latest unknown';
}
