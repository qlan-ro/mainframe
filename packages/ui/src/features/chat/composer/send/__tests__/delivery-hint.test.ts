/** What an empty field says while the agent works (C9): the default on Enter, the other way on ⌥ / Alt. */
import { describe, expect, it } from 'vitest';
import { alternateEnterLabel, runningHint } from '../delivery-hint';

describe('runningHint', () => {
  it.each([
    ['queue first on a Mac', 'queue', true, true, 'turn', 'Enter sends when the agent finishes · ⌥ Enter sends now'],
    ['steer first on a Mac', 'steer', true, true, 'turn', 'Enter sends now · ⌥ Enter sends when the agent finishes'],
    [
      'queue first elsewhere',
      'queue',
      true,
      false,
      'turn',
      'Enter sends when the agent finishes · Alt+Enter sends now',
    ],
    [
      'steer first elsewhere',
      'steer',
      true,
      false,
      'turn',
      'Enter sends now · Alt+Enter sends when the agent finishes',
    ],
    ['an agent that cannot steer', 'queue', false, true, 'turn', 'Enter sends when the agent finishes'],
    [
      'background agents alone',
      'queue',
      true,
      true,
      'agents',
      'Enter sends when the background agents finish · ⌥ Enter sends now',
    ],
  ] as const)('%s', (_case, enter, canSteer, isMac, busy, expected) => {
    expect(runningHint(enter, canSteer, isMac, busy)).toBe(expected);
  });
});

it('names the alternate Enter for the platform', () => {
  expect([alternateEnterLabel(true), alternateEnterLabel(false)]).toEqual(['⌥ Enter', 'Alt+Enter']);
});
