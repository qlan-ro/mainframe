/** What an empty field says while a turn runs (C9): the default on Enter, the other way on ⌥ / Alt. */
import { describe, expect, it } from 'vitest';
import { alternateEnterLabel, runningHint } from '../delivery-hint';

describe('runningHint', () => {
  it.each([
    ['queue first on a Mac', 'queue', true, true, 'Enter to queue · ⌥ Enter to steer'],
    ['steer first on a Mac', 'steer', true, true, 'Enter to steer · ⌥ Enter to queue'],
    ['queue first elsewhere', 'queue', true, false, 'Enter to queue · Alt+Enter to steer'],
    ['steer first elsewhere', 'steer', true, false, 'Enter to steer · Alt+Enter to queue'],
    ['an agent that cannot steer', 'queue', false, true, 'Enter to queue'],
  ] as const)('%s', (_case, enter, canSteer, isMac, expected) => {
    expect(runningHint(enter, canSteer, isMac)).toBe(expected);
  });
});

it('names the alternate Enter for the platform', () => {
  expect([alternateEnterLabel(true), alternateEnterLabel(false)]).toEqual(['⌥ Enter', 'Alt+Enter']);
});
