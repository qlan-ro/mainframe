/**
 * Pure view-model derivations + formatting for the quota surface. All quota
 * reasoning lives here (over the mirrored lifecycle helpers), never in the React
 * components, so the render layer is pure wiring.
 */
import type { ProviderQuota, QuotaWindow } from '@qlan-ro/mainframe-types';
import { collectQuotaWindows, deriveProviderStatus, isProviderStale, isWindowTrusted } from './quota-lifecycle';

/** Near-wall thresholds (tunable). At/above amber the capsule pins and warns; at/above red it alarms. */
export const QUOTA_AMBER_THRESHOLD = 75;
export const QUOTA_RED_THRESHOLD = 90;

export type QuotaSeverity = 'normal' | 'amber' | 'red';

/** Display rounding for a used-percent value — providers disagree on precision. */
export function formatUsedPercent(usedPercent: number): number {
  return Math.round(usedPercent);
}

export function severityOf(usedPercent: number): QuotaSeverity {
  if (usedPercent >= QUOTA_RED_THRESHOLD) return 'red';
  if (usedPercent >= QUOTA_AMBER_THRESHOLD) return 'amber';
  return 'normal';
}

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
  usedPercent: number;
  severity: QuotaSeverity;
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
          usedPercent: window.usedPercent,
          severity: severityOf(window.usedPercent),
          resetsAt: window.resetsAt,
          stale,
        };
      });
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
