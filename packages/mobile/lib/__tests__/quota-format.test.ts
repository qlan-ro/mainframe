import { describe, it, expect } from 'vitest';
import type { ProviderQuota } from '@qlan-ro/mainframe-types';
import {
  deriveWarningWindow,
  deriveWindowList,
  formatRelativeReset,
  isProviderQuota,
  isProviderStale,
  severityOf,
  trustedWindows,
} from '../quota-format';

const HOUR = 3_600_000;
const NOW = 1_800_000_000_000;

function quota(overrides: Partial<ProviderQuota> = {}): ProviderQuota {
  return { status: 'ok', modelWindows: [], observedAt: NOW, ...overrides };
}

describe('severityOf', () => {
  it('is normal below 75, amber from 75, red from 90', () => {
    expect(severityOf(74.9)).toBe('normal');
    expect(severityOf(75)).toBe('amber');
    expect(severityOf(89.9)).toBe('amber');
    expect(severityOf(90)).toBe('red');
  });
});

describe('formatRelativeReset', () => {
  it('formats days, hours and minutes', () => {
    expect(formatRelativeReset(NOW + 26 * HOUR + 5 * 60_000, NOW)).toBe('1d 2h');
    expect(formatRelativeReset(NOW + 2 * HOUR + 10 * 60_000, NOW)).toBe('2h 10m');
    expect(formatRelativeReset(NOW + 45 * 60_000, NOW)).toBe('45m');
  });

  it('says now once the reset has passed and null when unknown', () => {
    expect(formatRelativeReset(NOW - 1, NOW)).toBe('now');
    expect(formatRelativeReset(null, NOW)).toBeNull();
  });
});

describe('isProviderQuota', () => {
  it('rejects the bare empty envelope the daemon sends when no quota is known', () => {
    expect(isProviderQuota({ success: true })).toBe(false);
    expect(isProviderQuota(null)).toBe(false);
  });

  it('accepts a quota blob', () => {
    expect(isProviderQuota(quota())).toBe(true);
  });
});

describe('trustedWindows', () => {
  it('drops a window whose reset time has passed', () => {
    const q = quota({
      session: { kind: 'session', usedPercent: 40, resetsAt: NOW - 1 },
      weekly: { kind: 'weekly', usedPercent: 20, resetsAt: NOW + HOUR },
    });
    expect(trustedWindows(q, NOW).map((w) => w.kind)).toEqual(['weekly']);
  });

  it('keeps a window with no reset time for its own duration after observation', () => {
    const session = { kind: 'session' as const, usedPercent: 10, resetsAt: null, observedAt: NOW - 4 * HOUR };
    expect(trustedWindows(quota({ session }), NOW)).toHaveLength(1);
    expect(trustedWindows(quota({ session }), NOW + 2 * HOUR)).toHaveLength(0);
  });

  it('shows only the windows present in the latest blob, so a dropped window disappears', () => {
    const before = quota({
      session: { kind: 'session', usedPercent: 30, resetsAt: NOW + HOUR },
      weekly: { kind: 'weekly', usedPercent: 60, resetsAt: NOW + 24 * HOUR },
    });
    const after = quota({ weekly: { kind: 'weekly', usedPercent: 61, resetsAt: NOW + 24 * HOUR } });
    expect(deriveWindowList(before, NOW).map((w) => w.label)).toEqual(['5-hour', 'Weekly']);
    expect(deriveWindowList(after, NOW).map((w) => w.label)).toEqual(['Weekly']);
  });
});

describe('deriveWindowList', () => {
  it('orders session, weekly, then per-model windows with labels and severities', () => {
    const q = quota({
      session: { kind: 'session', usedPercent: 92, resetsAt: NOW + HOUR },
      weekly: { kind: 'weekly', usedPercent: 50, resetsAt: NOW + 48 * HOUR },
      modelWindows: [{ kind: 'weekly-model', usedPercent: 80, resetsAt: NOW + 48 * HOUR, label: 'Opus' }],
    });
    expect(deriveWindowList(q, NOW).map((w) => [w.label, w.severity])).toEqual([
      ['5-hour', 'red'],
      ['Weekly', 'normal'],
      ['Weekly · Opus', 'amber'],
    ]);
  });
});

describe('deriveWarningWindow', () => {
  it('is null for unknown quota and for windows below the amber threshold', () => {
    expect(deriveWarningWindow(undefined, NOW)).toBeNull();
    const calm = quota({ session: { kind: 'session', usedPercent: 74, resetsAt: NOW + HOUR } });
    expect(deriveWarningWindow(calm, NOW)).toBeNull();
  });

  it('picks the fullest trusted window', () => {
    const q = quota({
      session: { kind: 'session', usedPercent: 78, resetsAt: NOW + HOUR },
      weekly: { kind: 'weekly', usedPercent: 93, resetsAt: NOW + 48 * HOUR },
    });
    expect(deriveWarningWindow(q, NOW)).toMatchObject({ tag: 'wk', usedPercent: 93, severity: 'red', stale: false });
  });

  it('ignores an expired window even when it is the fullest', () => {
    const q = quota({
      session: { kind: 'session', usedPercent: 99, resetsAt: NOW - 1 },
      weekly: { kind: 'weekly', usedPercent: 40, resetsAt: NOW + HOUR },
    });
    expect(deriveWarningWindow(q, NOW)).toBeNull();
  });

  it('flags quota observed 12+ minutes ago as stale', () => {
    const q = quota({
      observedAt: NOW - 13 * 60_000,
      session: { kind: 'session', usedPercent: 80, resetsAt: NOW + HOUR },
    });
    expect(isProviderStale(q, NOW)).toBe(true);
    expect(deriveWarningWindow(q, NOW)?.stale).toBe(true);
  });
});
