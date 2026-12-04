import { describe, it, expect } from 'vitest';
import type { ProviderQuota } from '@qlan-ro/mainframe-types';
import {
  QUOTA_AMBER_THRESHOLD,
  QUOTA_RED_THRESHOLD,
  deriveUsageWindows,
  formatRelativeReset,
  formatUsedPercent,
  severityOf,
  windowLabel,
} from '../quota-format';

const NOW = 1_752_750_000_000; // fixed injected clock
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

describe('severityOf', () => {
  it('maps percentages to the three tunable severities', () => {
    expect(severityOf(0)).toBe('normal');
    expect(severityOf(74)).toBe('normal');
    expect(severityOf(QUOTA_AMBER_THRESHOLD)).toBe('amber'); // 75
    expect(severityOf(89)).toBe('amber');
    expect(severityOf(QUOTA_RED_THRESHOLD)).toBe('red'); // 90
    expect(severityOf(100)).toBe('red');
  });
});

describe('deriveUsageWindows', () => {
  it('runs provider by provider, each provider smallest window first', () => {
    const claude: ProviderQuota = {
      status: 'ok',
      observedAt: NOW - 40_000,
      session: { kind: 'session', usedPercent: 3, resetsAt: NOW + 2 * HOUR },
      weekly: { kind: 'weekly', usedPercent: 41, resetsAt: NOW + 4 * DAY },
      modelWindows: [{ kind: 'weekly-model', usedPercent: 59, resetsAt: NOW + 6 * DAY, label: 'Fable' }],
    };
    const codex: ProviderQuota = {
      status: 'ok',
      observedAt: NOW,
      weekly: { kind: 'weekly', usedPercent: 17, resetsAt: NOW + 6 * DAY },
      modelWindows: [],
    };
    expect(deriveUsageWindows({ codex, claude }, NOW)).toEqual([
      {
        key: 'claude:5-hour',
        providerId: 'claude',
        providerLabel: 'Claude',
        kind: 'session',
        label: '5-hour',
        usedPercent: 3,
        severity: 'normal',
        resetsAt: NOW + 2 * HOUR,
        stale: false,
      },
      {
        key: 'claude:Weekly',
        providerId: 'claude',
        providerLabel: 'Claude',
        kind: 'weekly',
        label: 'Weekly',
        usedPercent: 41,
        severity: 'normal',
        resetsAt: NOW + 4 * DAY,
        stale: false,
      },
      {
        key: 'claude:Weekly · Fable',
        providerId: 'claude',
        providerLabel: 'Claude',
        kind: 'weekly-model',
        label: 'Weekly · Fable',
        usedPercent: 59,
        severity: 'normal',
        resetsAt: NOW + 6 * DAY,
        stale: false,
      },
      {
        key: 'codex:Weekly',
        providerId: 'codex',
        providerLabel: 'Codex',
        kind: 'weekly',
        label: 'Weekly',
        usedPercent: 17,
        severity: 'normal',
        resetsAt: NOW + 6 * DAY,
        stale: false,
      },
    ]);
  });

  it('drops an expired window but keeps the provider while another window is trusted', () => {
    const claude: ProviderQuota = {
      status: 'ok',
      observedAt: NOW,
      session: { kind: 'session', usedPercent: 1, resetsAt: NOW - HOUR },
      weekly: { kind: 'weekly', usedPercent: 53, resetsAt: NOW + 6 * DAY },
      modelWindows: [],
    };
    expect(deriveUsageWindows({ claude }, NOW).map((i) => i.key)).toEqual(['claude:Weekly']);
  });

  it('leaves out a provider with no blob or with every window expired', () => {
    const claude: ProviderQuota = {
      status: 'ok',
      observedAt: NOW - 6 * HOUR,
      modelWindows: [],
      session: { kind: 'session', usedPercent: 50, resetsAt: NOW - HOUR },
    };
    expect(deriveUsageWindows({ claude, codex: undefined }, NOW)).toEqual([]);
  });

  it('flags stale past the 12-minute threshold while still showing last-known numbers', () => {
    const claude: ProviderQuota = {
      status: 'ok',
      observedAt: NOW - 13 * 60 * 1000,
      modelWindows: [],
      session: { kind: 'session', usedPercent: 44, resetsAt: NOW + 2 * HOUR },
    };
    expect(deriveUsageWindows({ claude }, NOW)).toMatchObject([{ usedPercent: 44, stale: true }]);
  });
});

describe('windowLabel', () => {
  it('labels each window kind', () => {
    expect(windowLabel({ kind: 'session', usedPercent: 0, resetsAt: null })).toBe('5-hour');
    expect(windowLabel({ kind: 'weekly', usedPercent: 0, resetsAt: null })).toBe('Weekly');
    expect(windowLabel({ kind: 'weekly-model', usedPercent: 0, resetsAt: null, label: 'Fable' })).toBe(
      'Weekly · Fable',
    );
    expect(windowLabel({ kind: 'weekly-model', usedPercent: 0, resetsAt: null })).toBe('Weekly · model');
  });
});

describe('formatRelativeReset', () => {
  it('renders days, hours, or minutes and "now" past reset; null when unknown', () => {
    expect(formatRelativeReset(NOW + 6 * DAY + 2 * HOUR, NOW)).toBe('6d 2h');
    expect(formatRelativeReset(NOW + 2 * HOUR + 10 * 60_000, NOW)).toBe('2h 10m');
    expect(formatRelativeReset(NOW + 9 * 60_000, NOW)).toBe('9m');
    expect(formatRelativeReset(NOW - 5000, NOW)).toBe('now');
    expect(formatRelativeReset(null, NOW)).toBeNull();
  });
});

describe('formatUsedPercent — one formatter for every provider (rounding parity)', () => {
  it('rounds fractional percents the way a provider that reports raw floats would (Codex-style)', () => {
    expect(formatUsedPercent(41.7)).toBe(42);
    expect(formatUsedPercent(41.4)).toBe(41);
  });

  it('passes through an already-integer percent unchanged (Claude-style)', () => {
    expect(formatUsedPercent(36)).toBe(36);
  });
});
