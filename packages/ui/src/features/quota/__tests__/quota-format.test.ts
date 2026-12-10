import { expect, it } from 'vitest';
import { formatRelativeReset } from '../quota-format';

const NOW = 1_752_750_000_000;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

it.each([
  ['6d 2h', NOW + 146 * HOUR],
  ['2h 10m', NOW + 2 * HOUR + 10 * MINUTE],
  ['9m', NOW + 9 * MINUTE],
  ['now', NOW - 5000],
  [null, null],
])('writes the time left as %s', (text, resetsAt) => {
  expect(formatRelativeReset(resetsAt, NOW)).toBe(text);
});
