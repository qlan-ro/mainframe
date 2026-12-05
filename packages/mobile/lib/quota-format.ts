/**
 * Pure derivations for provider plan quota (rate-limit headroom, not context usage).
 * Mirrors desktop `features/quota/quota-lifecycle.ts` + `quota-format.ts`: a window with
 * no `resetsAt` is trusted for a synthesized duration from its own observation, a
 * provider with zero trusted windows is `unknown`, and severity flips at 75% / 90%.
 */
import type { ProviderQuota, QuotaWindow } from '@qlan-ro/mainframe-types';

/** Providers that report plan quota, in display order. */
export const QUOTA_PROVIDERS: readonly { id: string; label: string }[] = [
  { id: 'claude', label: 'Claude' },
  { id: 'codex', label: 'Codex' },
];

export const QUOTA_AMBER_THRESHOLD = 75;
export const QUOTA_RED_THRESHOLD = 90;

const MIN_MS = 60 * 1000;
const HOUR_MS = 60 * MIN_MS;
const DAY_MS = 24 * HOUR_MS;

const SESSION_WINDOW_DURATION_MS = 5 * HOUR_MS;
const WEEKLY_WINDOW_DURATION_MS = 7 * DAY_MS;
/** Age past which a provider blob is flagged stale, ahead of its expiry ceiling. */
const STALE_THRESHOLD_MS = 12 * MIN_MS;

export type QuotaSeverity = 'normal' | 'amber' | 'red';

/**
 * `GET quota` answers `{ success: true }` with no `data` when nothing is observed yet, and
 * the api helper hands that bare envelope back — so accept only a real quota blob.
 */
export function isProviderQuota(value: unknown): value is ProviderQuota {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Partial<ProviderQuota>;
  return typeof v.observedAt === 'number' && Array.isArray(v.modelWindows);
}

export function collectQuotaWindows(quota: ProviderQuota): QuotaWindow[] {
  return [quota.session, quota.weekly, ...quota.modelWindows].filter((w): w is QuotaWindow => w != null);
}

function effectiveResetAt(window: QuotaWindow, observedAt: number): number {
  const duration = window.kind === 'session' ? SESSION_WINDOW_DURATION_MS : WEEKLY_WINDOW_DURATION_MS;
  return window.resetsAt ?? (window.observedAt ?? observedAt) + duration;
}

export function isWindowTrusted(window: QuotaWindow, observedAt: number, now: number): boolean {
  return now < effectiveResetAt(window, observedAt);
}

export function trustedWindows(quota: ProviderQuota, now: number): QuotaWindow[] {
  return collectQuotaWindows(quota).filter((w) => isWindowTrusted(w, quota.observedAt, now));
}

export function isProviderStale(quota: ProviderQuota, now: number): boolean {
  return now - quota.observedAt >= STALE_THRESHOLD_MS;
}

export function severityOf(usedPercent: number): QuotaSeverity {
  if (usedPercent >= QUOTA_RED_THRESHOLD) return 'red';
  if (usedPercent >= QUOTA_AMBER_THRESHOLD) return 'amber';
  return 'normal';
}

export function formatUsedPercent(usedPercent: number): number {
  return Math.round(usedPercent);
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

/** Short tag for a compact indicator. */
export function windowTag(kind: QuotaWindow['kind']): string {
  return kind === 'session' ? '5h' : 'wk';
}

/** "2h 10m" / "3d 4h" / "45m"; "now" once past; null when the provider gave no reset time. */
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

export function minutesAgo(observedAt: number, now: number): number {
  return Math.max(0, Math.round((now - observedAt) / MIN_MS));
}

export interface QuotaWindowVm {
  key: string;
  kind: QuotaWindow['kind'];
  label: string;
  usedPercent: number;
  severity: QuotaSeverity;
  resetsAt: number | null;
}

/** Trusted windows for the Settings list, smallest window first (session, weekly, per-model). */
export function deriveWindowList(quota: ProviderQuota, now: number): QuotaWindowVm[] {
  return trustedWindows(quota, now).map((w) => ({
    key: `${w.kind}:${w.label ?? ''}`,
    kind: w.kind,
    label: windowLabel(w),
    usedPercent: w.usedPercent,
    severity: severityOf(w.usedPercent),
    resetsAt: w.resetsAt,
  }));
}

export interface TightestWindowVm {
  tag: string;
  label: string;
  usedPercent: number;
  severity: QuotaSeverity;
  resetsAt: number | null;
  stale: boolean;
}

/**
 * The window closest to its wall, for the in-chat indicator. `null` while the provider's
 * quota is unknown or every window is below the amber threshold — the indicator only
 * speaks up when there is something to warn about.
 */
export function deriveWarningWindow(quota: ProviderQuota | undefined, now: number): TightestWindowVm | null {
  if (!quota) return null;
  const windows = trustedWindows(quota, now);
  if (windows.length === 0) return null;
  const tightest = windows.reduce((a, b) => (b.usedPercent > a.usedPercent ? b : a));
  const severity = severityOf(tightest.usedPercent);
  if (severity === 'normal') return null;
  return {
    tag: windowTag(tightest.kind),
    label: windowLabel(tightest),
    usedPercent: tightest.usedPercent,
    severity,
    resetsAt: tightest.resetsAt,
    stale: isProviderStale(quota, now),
  };
}
