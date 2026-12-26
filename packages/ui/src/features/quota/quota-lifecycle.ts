/** Which quota windows can still be trusted, and when a provider's numbers are stale. */
import type { ProviderQuota, QuotaWindow } from '@qlan-ro/mainframe-types';

/** How long a session window stays trusted when the provider gives no resetsAt. */
export const SESSION_WINDOW_DURATION_MS = 5 * 60 * 60 * 1000;

/** How long a weekly/weekly-model window stays trusted when the provider gives no resetsAt. */
export const WEEKLY_WINDOW_DURATION_MS = 7 * 24 * 60 * 60 * 1000;

/** Age past which a provider blob is flagged stale, ahead of its expiry ceiling. */
export const STALE_THRESHOLD_MS = 12 * 60 * 1000;

function windowDurationMs(kind: QuotaWindow['kind']): number {
  return kind === 'session' ? SESSION_WINDOW_DURATION_MS : WEEKLY_WINDOW_DURATION_MS;
}

/**
 * A null resetsAt is synthesized into a ceiling so a window can't display forever.
 * The ceiling anchors to the window's own observedAt when set, so a data-free push
 * (which bumps the blob-level observedAt) can't float this window's ceiling forward.
 */
export function effectiveResetAt(window: QuotaWindow, observedAt: number): number {
  return window.resetsAt ?? (window.observedAt ?? observedAt) + windowDurationMs(window.kind);
}

export function isWindowTrusted(window: QuotaWindow, observedAt: number, now: number): boolean {
  return now < effectiveResetAt(window, observedAt);
}

/** Staleness is a separate signal from expiry: it can fire well before a window's ceiling. */
export function isProviderStale(quota: ProviderQuota, now: number): boolean {
  return now - quota.observedAt >= STALE_THRESHOLD_MS;
}

export function collectQuotaWindows(quota: ProviderQuota): QuotaWindow[] {
  return [quota.session, quota.weekly, ...quota.modelWindows].filter((window): window is QuotaWindow => window != null);
}

/** Fail-closed (#251): zero trusted windows fails the whole provider to `unknown`. */
export function deriveProviderStatus(quota: ProviderQuota, now: number): 'ok' | 'unknown' {
  const hasTrustedWindow = collectQuotaWindows(quota).some((window) => isWindowTrusted(window, quota.observedAt, now));
  return hasTrustedWindow ? 'ok' : 'unknown';
}
