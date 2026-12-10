import { expect, it } from 'vitest';
import { formatCompactTime } from '../compact-time';

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const MONTH = 30 * DAY;
const YEAR = 365 * DAY;

it.each([
  // A future timestamp never reads as a negative.
  [-5 * MINUTE, 'now'],
  [0, 'now'],
  [59 * SECOND, 'now'],
  [MINUTE, '1m'],
  [59 * MINUTE, '59m'],
  [HOUR, '1h'],
  [HOUR + 59 * MINUTE, '1h'],
  [23 * HOUR, '23h'],
  [DAY, '1d'],
  [2 * DAY - SECOND, '1d'],
  [6 * DAY, '6d'],
  [7 * DAY, '1w'],
  [MONTH - DAY, '4w'],
  [MONTH, '1mo'],
  [YEAR - DAY, '12mo'],
  [YEAR, '1y'],
  [2 * YEAR - DAY, '1y'],
  [3 * YEAR, '3y'],
])('floors %i ms to one unit: %s', (elapsed, label) => {
  const now = new Date('2026-08-04T12:00:00Z').getTime();
  expect(formatCompactTime(now - elapsed, now)).toBe(label);
});
