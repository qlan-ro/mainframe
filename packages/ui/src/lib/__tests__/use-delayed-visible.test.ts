// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useDelayedVisible } from '../use-delayed-visible';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const loading = { active: true, resetKey: 'a' };
const done = { active: false, resetKey: 'a' };
const otherChat = { active: true, resetKey: 'b' };

/** Each step renders the props, lets the time pass, and names what shows then. */
type Step = [props: typeof loading, ms: number, visible: boolean];

it.each<[string, number, Step[]]>([
  [
    'nothing for an activity shorter than the delay',
    200,
    [
      [loading, 199, false],
      [done, 1000, false],
    ],
  ],
  [
    'after the delay, then for the minimum once the activity ends',
    200,
    [
      [loading, 199, false],
      [loading, 1, true],
      [loading, 50, true],
      [done, 249, true],
      [done, 1, false],
    ],
  ],
  [
    'no longer than the activity once the minimum has passed',
    200,
    [
      [loading, 900, true],
      [done, 0, false],
    ],
  ],
  [
    'on the first render without a delay, still for the minimum',
    0,
    [
      [loading, 0, true],
      [loading, 100, true],
      [done, 199, true],
      [done, 1, false],
    ],
  ],
  [
    'from the start again when the key changes',
    200,
    [
      [loading, 200, true],
      [otherChat, 0, false],
      [otherChat, 200, true],
    ],
  ],
])('shows %s', (_name, delay, steps) => {
  const renders: boolean[] = [];
  const { result, rerender } = renderHook(
    ({ active, resetKey }) => {
      const shown = useDelayedVisible(active, { delay, minVisible: 300, resetKey });
      renders.push(shown);
      return shown;
    },
    { initialProps: steps[0]![0] },
  );
  expect(renders[0], 'first render').toBe(delay === 0);
  for (const [index, [props, ms, visible]] of steps.entries()) {
    rerender(props);
    act(() => void vi.advanceTimersByTime(ms));
    expect(result.current, `step ${index}`).toBe(visible);
  }
});
