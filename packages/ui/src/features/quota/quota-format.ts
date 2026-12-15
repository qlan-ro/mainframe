/**
 * Pure view-model derivations + formatting for the quota surface. All quota
 * reasoning lives here (over the mirrored lifecycle helpers), never in the React
 * components, so the render layer is pure wiring.
 */
import type { ProviderQuota, QuotaWindow } from '@qlan-ro/mainframe-types';
import { collectQuotaWindows, deriveProviderStatus, isProviderStale, isWindowTrusted } from './quota-lifecycle';

/** Display rounding for a used-percent value — providers disagree on precision. */
export function formatUsedPercent(usedPercent: number): number {
  return Math.round(usedPercent);
}

/** Used-percent thresholds for warning (amber / close to exhausted) and critical (red). */
export const USAGE_WARNING_PERCENT = 75;
export const USAGE_CRITICAL_PERCENT = 90;

/** Provider display metadata keyed by adapter id. Both always get a section in the Usage footer. */
export const QUOTA_PROVIDERS: readonly { id: string; label: string }[] = [
  { id: 'claude', label: 'Claude' },
  { id: 'codex', label: 'Codex' },
];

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
        return {
          key: `${provider.id}:${label}`,
          providerId: provider.id,
          providerLabel: provider.label,
          kind: window.kind,
          label,
          compactLabel: window.kind === 'session' ? '5h' : window.kind === 'weekly' ? 'Week' : window.label || 'Model',
          usedPercent: window.usedPercent,
          resetsAt: window.resetsAt,
          stale,
        };
      });
  });
}

function selectMainProviderWindow(group: readonly UsageWindow[]): UsageWindow | undefined {
  const session = group.find((item) => item.kind === 'session');
  if (session) return session;
  return group.reduce<UsageWindow | undefined>(
    (fullest, item) => (!fullest || item.usedPercent > fullest.usedPercent ? item : fullest),
    undefined,
  );
}

/**
 * Picks the windows to roll through in the collapsed Usage footer:
 * - When any limit is close to exhaustion (>= 75%), show only those limits,
 *   tightest first (ties keep provider and shortest-window order).
 * - Otherwise, roll through each provider's main limit (5-hour session, falling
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
    const main = selectMainProviderWindow(group);
    return main ? [main] : [];
  });
}

export function windowLabel(window: QuotaWindow): string {
  switch (window.kind) {
    case 'session':
      return '5-hour';
    case 'weekly':
      return 'Weekly';
    case 'weekly-model':
      return window.label ? `Weekly · ${window.label}` : 'Weekly · model';
  }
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

/** Subtitle caption for expanded usage rows ("Weekly · Resets in 2d 8h"). */
export function formatResetCaption(windowText: string, resetsAt: number | null, now: number): string {
  const rel = formatRelativeReset(resetsAt, now);
  if (!rel) return windowText;
  return `${windowText} · ${rel === 'now' ? 'Resets now' : `Resets in ${rel}`}`;
}
