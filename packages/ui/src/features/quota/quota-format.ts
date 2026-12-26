/**
 * Pure view-model derivations + formatting for the quota surface. All quota
 * reasoning lives here (over the mirrored lifecycle helpers), never in the React
 * components, so the render layer is pure wiring.
 */
import { QUOTA_PROVIDERS, windowLabel } from '@qlan-ro/mainframe-client-core/side-band/quota';
import type { ProviderQuota, QuotaWindow } from '@qlan-ro/mainframe-types';
import {
  SESSION_WINDOW_DURATION_MS,
  WEEKLY_WINDOW_DURATION_MS,
  collectQuotaWindows,
  deriveProviderStatus,
  isProviderStale,
  isWindowTrusted,
} from './quota-lifecycle';

/** Display rounding for a used-percent value — providers disagree on precision. */
export function formatUsedPercent(usedPercent: number): number {
  return Math.round(usedPercent);
}

export const USAGE_WARNING_PERCENT = 75;

export interface UsageWindow {
  /** Stable across re-derivations, for rendering the same window across quota updates. */
  key: string;
  providerId: string;
  providerLabel: string;
  kind: QuotaWindow['kind'];
  label: string;
  /** The models a provider counts apart, each with its own 5-hour and weekly limit. */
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
    const all = collectQuotaWindows(quota);
    const pools = new Set(all.flatMap((window) => (window.kind === 'session' && window.label) || []));
    return all
      .filter((window) => isWindowTrusted(window, quota.observedAt, now))
      .map((window) => {
        const label = windowLabel(window);
        return {
          key: `${provider.id}:${label}`,
          providerId: provider.id,
          providerLabel: provider.label,
          kind: window.kind,
          label,
          pool: window.label && pools.has(window.label) ? window.label : undefined,
          usedPercent: window.usedPercent,
          resetsAt: window.resetsAt,
          stale,
        };
      });
  });
}

/** The limit that runs out first at its average pace, when any will before it resets. */
export function soonestForecast(items: readonly UsageWindow[], now: number) {
  let soonest: { item: UsageWindow; untilFull: number; forecast: string } | undefined;
  for (const item of items) {
    const { untilFull, forecast } = usagePace(item, now);
    if (forecast && untilFull < (soonest?.untilFull ?? Infinity)) soonest = { item, untilFull, forecast };
  }
  return soonest;
}

function selectUsageWindow(items: readonly UsageWindow[], now: number) {
  const pressing = items.find((item) => item.usedPercent >= 100) ?? soonestForecast(items, now)?.item;
  if (pressing) return pressing;
  const highest = (a: UsageWindow, b: UsageWindow) => (b.usedPercent > a.usedPercent ? b : a);

  const sessions = items.filter((item) => item.kind === 'session');
  const short = sessions.length ? sessions.reduce(highest) : undefined;
  const weekly = items.filter((item) => item.kind !== 'session');
  const week = weekly.length ? weekly.reduce(highest) : undefined;
  if (!short || (week && week.usedPercent >= USAGE_WARNING_PERCENT && week.usedPercent > short.usedPercent))
    return week;
  return short;
}

export function selectCollapsedUsageWindows(items: readonly UsageWindow[], now: number): UsageWindow[] {
  const byProvider = new Map<string, UsageWindow[]>();
  for (const item of items) {
    const group = byProvider.get(item.providerId);
    if (group) group.push(item);
    else byProvider.set(item.providerId, [item]);
  }
  return [...byProvider.values()].flatMap((group) => {
    const main = selectUsageWindow(group, now);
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

/** Reset phrase for the footer's name ("Resets in 2d 8h"); null when unknown. */
export function formatResetPhrase(resetsAt: number | null, now: number): string | null {
  const rel = formatRelativeReset(resetsAt, now);
  if (!rel) return null;
  return rel === 'now' ? 'Resets now' : `Resets in ${rel}`;
}

type Pace = { mark?: number } & ({ forecast: string; untilFull: number } | { forecast?: undefined; untilFull?: never });

export function usagePace(item: UsageWindow, now: number): Pace {
  if (!item.resetsAt) return {};
  const short = item.kind === 'session';
  const duration = short ? SESSION_WINDOW_DURATION_MS : WEEKLY_WINDOW_DURATION_MS;
  const remaining = item.resetsAt - now;
  const elapsed = duration - remaining;
  if (elapsed <= 0 || remaining <= 0) return {};
  const mark = (elapsed / duration) * 100;
  const used = item.usedPercent;
  if (item.stale || used <= mark || used >= 100) return { mark };
  const untilFull = (elapsed * (100 - used)) / used;
  if (untilFull > (short ? HOUR_MS : DAY_MS)) return { mark };
  const forecast = 'Full in ' + formatRelativeReset(now + Math.ceil(untilFull / MIN_MS) * MIN_MS, now);
  return { mark, forecast, untilFull };
}

/** The one time the footer shows: the first limit to run out, or the reset of the fullest one. */
export function usageNote(items: readonly UsageWindow[], now: number) {
  const soonest = soonestForecast(items, now);
  if (soonest)
    return {
      text: soonest.forecast,
      hint: `${soonest.item.providerLabel} ${soonest.forecast.toLowerCase()}`,
      warning: true,
    };
  const fullest = items.reduce<UsageWindow | undefined>(
    (a, b) => (a && a.usedPercent >= b.usedPercent ? a : b),
    undefined,
  );
  const text = formatRelativeReset(fullest?.resetsAt ?? null, now);
  if (!fullest || !text) return undefined;
  return { text, hint: `${fullest.providerLabel} resets ${text === 'now' ? text : 'in ' + text}`, warning: false };
}
