/**
 * Direct coverage for the pure lifecycle mirror (`quota-lifecycle.ts`) — the UI's
 * verbatim copy of `packages/core/src/quota`. The format tests always pass an
 * explicit `resetsAt`; these lock the branches they never reach, chiefly the
 * synthesized null-reset ceiling (#255), so the copy can't silently drift.
 */
import { describe, it, expect } from 'vitest';
import type { ProviderQuota, QuotaWindow } from '@qlan-ro/mainframe-types';
import {
  SESSION_WINDOW_DURATION_MS,
  WEEKLY_WINDOW_DURATION_MS,
  collectQuotaWindows,
  effectiveResetAt,
  isWindowTrusted,
} from '../quota-lifecycle';

const NOW = 1_752_750_000_000;
const HOUR = 3_600_000;

describe('effectiveResetAt — null reset synthesizes a per-kind ceiling', () => {
  it('synthesizes observedAt + 5h for a null-reset session window', () => {
    const w: QuotaWindow = { kind: 'session', usedPercent: 10, resetsAt: null };
    expect(effectiveResetAt(w, NOW)).toBe(NOW + SESSION_WINDOW_DURATION_MS);
    expect(SESSION_WINDOW_DURATION_MS).toBe(5 * HOUR);
  });

  it('synthesizes observedAt + 7d for a null-reset weekly / weekly-model window', () => {
    const weekly: QuotaWindow = { kind: 'weekly', usedPercent: 10, resetsAt: null };
    const model: QuotaWindow = { kind: 'weekly-model', usedPercent: 10, resetsAt: null };
    expect(effectiveResetAt(weekly, NOW)).toBe(NOW + WEEKLY_WINDOW_DURATION_MS);
    expect(effectiveResetAt(model, NOW)).toBe(NOW + WEEKLY_WINDOW_DURATION_MS);
    expect(WEEKLY_WINDOW_DURATION_MS).toBe(7 * 24 * HOUR);
  });

  it('anchors the null-reset ceiling to the window observedAt, ignoring the blob observedAt', () => {
    const w: QuotaWindow = { kind: 'session', usedPercent: 10, resetsAt: null, observedAt: NOW - 4 * HOUR };
    // The blob observedAt (NOW) is bumped by a data-free push; the window's own observedAt
    // must still anchor the ceiling so it doesn't float forward.
    expect(effectiveResetAt(w, NOW)).toBe(NOW - 4 * HOUR + SESSION_WINDOW_DURATION_MS);
  });
});

describe('isWindowTrusted — trusted until the (real or synthesized) ceiling passes', () => {
  it('trusts a null-reset session window inside its synthesized 5h ceiling', () => {
    const w: QuotaWindow = { kind: 'session', usedPercent: 50, resetsAt: null };
    expect(isWindowTrusted(w, NOW - 4 * HOUR, NOW)).toBe(true);
    expect(isWindowTrusted(w, NOW - 6 * HOUR, NOW)).toBe(false);
  });
});

describe('collectQuotaWindows — session, weekly, then model windows; skips absent', () => {
  it('flattens present windows in order and drops undefined ones', () => {
    const quota: ProviderQuota = {
      status: 'ok',
      observedAt: NOW,
      session: { kind: 'session', usedPercent: 12, resetsAt: NOW + HOUR },
      modelWindows: [{ kind: 'weekly-model', usedPercent: 40, resetsAt: NOW + HOUR, label: 'Fable' }],
    };
    expect(collectQuotaWindows(quota).map((w) => w.kind)).toEqual(['session', 'weekly-model']);
  });
});
