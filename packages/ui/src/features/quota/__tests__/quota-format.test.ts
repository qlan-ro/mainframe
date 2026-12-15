import { expect, it } from 'vitest';
import {
  formatRelativeReset,
  formatResetCaption,
  selectCollapsedUsageWindows,
  type UsageWindow,
} from '../quota-format';

const NOW = 1_752_750_000_000;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const win = (
  providerId: string,
  kind: UsageWindow['kind'],
  usedPercent: number,
  label = kind === 'session' ? '5-hour' : 'Weekly',
): UsageWindow => ({
  key: `${providerId}:${label}`,
  providerId,
  providerLabel: providerId === 'claude' ? 'Claude' : 'Codex',
  kind,
  label,
  compactLabel: kind === 'session' ? '5h' : 'Week',
  usedPercent,
  resetsAt: NOW + HOUR,
  stale: false,
});

it.each([
  ['6d 2h', NOW + 146 * HOUR],
  ['2h 10m', NOW + 2 * HOUR + 10 * MINUTE],
  ['9m', NOW + 9 * MINUTE],
  ['now', NOW - 5000],
  [null, null],
])('writes the time left as %s', (text, resetsAt) => {
  expect(formatRelativeReset(resetsAt, NOW)).toBe(text);
});

it('picks each provider main limit when every window is below 75%', () => {
  const items = [
    win('claude', 'session', 45),
    win('claude', 'weekly', 12),
    win('claude', 'weekly-model', 60, 'Weekly · Opus'),
    win('codex', 'weekly', 20),
    win('codex', 'weekly-model', 35, 'Weekly · Mini'),
  ];
  expect(selectCollapsedUsageWindows(items).map((item) => item.key)).toEqual(['claude:5-hour', 'codex:Weekly · Mini']);
});

it('focuses on limits at or above 75%, highest first, dropping low weeklies and healthy providers', () => {
  const items = [
    win('claude', 'session', 90),
    win('claude', 'weekly', 1),
    win('claude', 'weekly-model', 75, 'Weekly · Opus'),
    win('codex', 'session', 20),
    win('codex', 'weekly', 82),
  ];
  expect(selectCollapsedUsageWindows(items).map((item) => item.key)).toEqual([
    'claude:5-hour',
    'codex:Weekly',
    'claude:Weekly · Opus',
  ]);
});

it('keeps natural provider and window order for tied exhausting limits', () => {
  const items = [win('claude', 'session', 80), win('claude', 'weekly', 80), win('codex', 'session', 80)];
  expect(selectCollapsedUsageWindows(items).map((item) => item.key)).toEqual([
    'claude:5-hour',
    'claude:Weekly',
    'codex:5-hour',
  ]);
});

it('returns empty for no windows', () => {
  expect(selectCollapsedUsageWindows([])).toEqual([]);
});

it.each([
  ['Weekly · Resets in 2d 8h', 'Weekly', NOW + 56 * HOUR],
  ['5-hour · Resets now', '5-hour', NOW - 1000],
  ['Weekly', 'Weekly', null],
])('formats expanded reset caption as %s', (caption, windowText, resetsAt) => {
  expect(formatResetCaption(windowText, resetsAt, NOW)).toBe(caption);
});
