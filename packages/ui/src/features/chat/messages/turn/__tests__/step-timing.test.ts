import { expect, it } from 'vitest';
import { formatStepDuration, formatTurnDuration } from '../../../format-step';
import { stepElapsedMs, stepElapsedTicks } from '../step-timing';

type Timing = Parameters<typeof stepElapsedMs>[0];
const NOW = 5000;

it.each<[string, Timing, boolean, number | undefined, number | undefined]>([
  ['a finished interval, over what was reported', { startedAt: 1000, completedAt: 1400 }, false, 9000, 400],
  ['a running step up to now, over what was reported', { startedAt: 1000 }, true, 1200, 4000],
  ['no end for a step that stopped without one', { startedAt: 1000 }, false, undefined, undefined],
  ['a reported duration once it is over', undefined, false, 1200, 1200],
  ['no reported duration while it runs', undefined, true, 1200, undefined],
  ['no negative start', { startedAt: -1 }, true, undefined, undefined],
  ['no start that is not a number', { startedAt: NaN }, true, undefined, undefined],
  ['no endless start', { startedAt: Infinity }, true, undefined, undefined],
  ['no start still to come', { startedAt: 6000 }, true, undefined, undefined],
  ['no end before its start', { startedAt: 1000, completedAt: 900 }, true, undefined, undefined],
  ['no end that never comes', { startedAt: 1000, completedAt: Infinity }, true, undefined, undefined],
  ['no negative report', undefined, false, -1, undefined],
  ['no report that is not a number', undefined, false, NaN, undefined],
  ['no endless report', undefined, false, Infinity, undefined],
])('reads %s', (_what, timing, runs, reported, elapsed) => {
  expect(stepElapsedMs(timing, runs, NOW, reported)).toBe(elapsed);
});

it.each<[string, Timing, boolean, boolean]>([
  ['a step that runs', { startedAt: 1000 }, true, true],
  ['a step that stopped', { startedAt: 1000 }, false, false],
  ['a completion in the past', { startedAt: 1000, completedAt: 4000 }, true, false],
  // It resolves on a later tick.
  ['a completion the clock has not reached yet', { startedAt: 1000, completedAt: 6000 }, false, true],
  ['a malformed start', { startedAt: NaN }, true, false],
  ['no timing', undefined, true, false],
])('ticks only while the reading still moves with the clock: %s', (_what, timing, runs, ticks) => {
  expect(stepElapsedTicks(timing, runs, NOW)).toBe(ticks);
});

it('formats a step’s time to the tenth below ten seconds, and a turn’s in whole seconds, at least one', () => {
  expect([400, 6_800, 38_400, 64_000].map(formatStepDuration)).toEqual(['0.4s', '6.8s', '38s', '1m 04s']);
  expect([0, 18_400, 134_000].map(formatTurnDuration)).toEqual(['1s', '18s', '2m 14s']);
});
