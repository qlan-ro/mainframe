import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { HeartbeatWatchdog } from '../src/acp-heartbeat-watchdog';
import { runtime } from './runtime';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it('signals a gap for every two silent intervals, counted again from each heartbeat, until stopped', () => {
  const onGap = vi.fn();
  const watchdog = new HeartbeatWatchdog(1000, onGap, runtime);
  const gapsAfter = (ms: number) => {
    onGap.mockClear();
    vi.advanceTimersByTime(ms);
    return onGap.mock.calls.length;
  };
  watchdog.arm();
  expect(gapsAfter(6000)).toBe(3);
  expect(gapsAfter(1500)).toBe(0);
  watchdog.observe(1);
  expect(gapsAfter(1999)).toBe(0);
  expect(gapsAfter(1)).toBe(1);
  watchdog.stop();
  expect(gapsAfter(10_000)).toBe(0);
});

it('signals a gap at once when a heartbeat was skipped', () => {
  const onGap = vi.fn();
  const watchdog = new HeartbeatWatchdog(1000, onGap, runtime);
  watchdog.observe(1);
  watchdog.observe(2);
  expect(onGap).not.toHaveBeenCalled();
  watchdog.observe(4);
  expect(onGap).toHaveBeenCalledTimes(1);
});
