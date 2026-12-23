import { expect, it } from 'vitest';
import { olderRelease } from '../worker-update';

it.each([
  ['2.9.0', '2.10.0', true],
  ['2.10.0', '2.9.0', false],
  ['2.4.0', '2.4.0', false],
  ['2.4.0-rc.2', '2.4.0', true],
  ['2.4.0', '2.4.0-rc.2', false],
  ['2.4.0-rc.2', '2.4.0-rc.10', true],
  ['2.4.0-rc.10', '2.4.0-rc.2', false],
])('orders %s against %s', (a, b, older) => {
  expect(olderRelease(a, b)).toBe(older);
});
