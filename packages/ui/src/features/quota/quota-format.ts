/**
 * Pure view-model derivations + formatting for the quota surface. All quota
 * reasoning lives here (over the mirrored lifecycle helpers), never in the React
 * components, so the render layer is pure wiring.
 */
import { QUOTA_PROVIDERS, windowLabel } from '@qlan-ro/mainframe-client-core/side-band/quota';
import type { ProviderQuota, QuotaWindow } from '@qlan-ro/mainframe-types';
import { collectQuotaWindows, deriveProviderStatus, isProviderStale, isWindowTrusted } from './quota-lifecycle';

/** Display rounding for a used-percent value — providers disagree on precision. */
export function formatUsedPercent(usedPercent: number): number {
  return Math.round(usedPercent);
}

/** Used-percent thresholds for warning (amber / close to exhausted) and critical (red). */
export const USAGE_WARNING_PERCENT = 75;
export const USAGE_CRITICAL_PERCENT = 90;

/**
 * One trusted quota window for a provider.
 */
export interface UsageWindow {
  /** Stable across re-derivations, for rendering the same window across quota updates. */
  key: string;
  providerId: string;
  providerLabel: string;
  kind: QuotaWindow['kind'];
  label: string;
  compactLabel: string;
  pool?: string;
  usedPercent: number;
  resetsAt: number | null;
  stale: boolean;
}

export function deriveUsageWindows(byId: Record<string, ProviderQuota | undefined>, now: number): UsageWindow[] {
  return QUOTA_PROVIDERS.flatMap((provider) => {
    const quota = byId[provider.id];
    if (!quota || deriveProviderStatus(quota, now) === 'unknown') return [];
    const stale = isProviderStale(quota, now);
    return collectQuotaWindows(quota)
      .filter((window) => isWindowTrusted(window, quota.observedAt, now))
      .map((window) => {
        const label = windowLabel(window);
        const pool = provider.id === 'agy' ? (window.label ?? undefined) : undefined;
        return {
          key: `${provider.id}:${label}`,
          providerId: provider.id,
          providerLabel: provider.label,
          kind: window.kind,
          label,
          pool,
          compactLabel: pool
            ? `${window.kind === 'session' ? '5h' : 'wk'} ${pool.replace(' & ', '/')}`
            : compactWindowLabel(window),
          usedPercent: window.usedPercent,
          resetsAt: window.resetsAt,
          stale,
        };
      });
  });
}

function compactWindowLabel(window: QuotaWindow) {
  if (window.kind === 'weekly-model') return window.label || 'Model';
  return window.kind === 'session' ? '5h' : 'Week';
}

export function selectUsageWindow(items: readonly UsageWindow[]) {
  const highest = (a: UsageWindow, b: UsageWindow) => (b.usedPercent > a.usedPercent ? b : a);

  const sessions = items.filter((item) => item.kind === 'session');
  const short = sessions.length ? sessions.reduce(highest) : undefined;
  const weekly = items.filter((item) => item.kind !== 'session');
  const week = weekly.length ? weekly.reduce(highest) : undefined;
  if (!short || (week && week.usedPercent >= USAGE_WARNING_PERCENT && week.usedPercent >= short.usedPercent))
    return week;
  return short;
}

/**
 * Picks the windows to roll through in the collapsed Usage footer:
 * - When any limit is close to exhaustion (>= 75%), show only those limits,
 *   tightest first (ties keep provider and shortest-window order).
 * - Otherwise, roll through each provider's main limit (fullest 5-hour session, falling
 *   back to its fullest weekly window when 5-hour is absent).
 */
export function selectCollapsedUsageWindows(items: readonly UsageWindow[]): UsageWindow[] {
  const exhausting = items.filter((item) => item.usedPercent >= USAGE_WARNING_PERCENT);
  if (exhausting.length > 0) {
    return [...exhausting].sort((a, b) => b.usedPercent - a.usedPercent);
  }
  const byProvider = new Map<string, UsageWindow[]>();
  for (const item of items) {
    const group = byProvider.get(item.providerId);
    if (group) group.push(item);
    else byProvider.set(item.providerId, [item]);
  }
  return [...byProvider.values()].flatMap((group) => {
    const main = selectUsageWindow(group);
    return main ? [main] : [];
  });
}

const MIN_MS = 60 * 1000;
const HOUR_MS = 60 * MIN_MS;
const DAY_MS = 24 * HOUR_MS;

/** Friendly relative reset for the Usage footer ("2h 10m"); null when unknown. */
export function formatRelativeReset(resetsAt: number | null, now: number): string | null {
  if (resetsAt == null) return null;
  const delta = resetsAt - now;
  if (delta <= 0) return 'now';
  const days = Math.floor(delta / DAY_MS);
  const hours = Math.floor((delta % DAY_MS) / HOUR_MS);
  const mins = Math.floor((delta % HOUR_MS) / MIN_MS);
  if (days >= 1) return `${days}d ${hours}h`;
  if (hours >= 1) return `${hours}h ${mins}m`;
  return `${mins}m`;
}

/** Reset phrase for expanded usage rows ("Resets in 2d 8h"); null when unknown. */
export function formatResetPhrase(resetsAt: number | null, now: number): string | null {
  const rel = formatRelativeReset(resetsAt, now);
  if (!rel) return null;
  return rel === 'now' ? 'Resets now' : `Resets in ${rel}`;
}
