import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NeedsReplayCooldown } from '../needs-replay-cooldown';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it('coalesces repeated missing items at 2/4/8/16/30 seconds without permanent give-up', async () => {
  const request = vi.fn();
  const cooldown = new NeedsReplayCooldown(request, () => false);
  cooldown.signal();
  for (const [index, delay] of [2000, 4000, 8000, 16000, 30000, 30000].entries()) {
    cooldown.signal();
    cooldown.signal();
    cooldown.settled(true);
    await vi.advanceTimersByTimeAsync(delay - 1);
    expect(request).toHaveBeenCalledTimes(index + 1);
    await vi.advanceTimersByTimeAsync(1);
    expect(request).toHaveBeenCalledTimes(index + 2);
  }
});

it('resets after a quiet expiry and allows a new immediate attempt', async () => {
  const request = vi.fn();
  const cooldown = new NeedsReplayCooldown(request, () => false);
  cooldown.signal();
  cooldown.signal();
  cooldown.settled(true);
  await vi.advanceTimersByTimeAsync(2000);
  cooldown.settled(true);
  await vi.advanceTimersByTimeAsync(4000);
  cooldown.signal();
  expect(request).toHaveBeenCalledTimes(3);
  cooldown.signal();
  cooldown.settled(true);
  await vi.advanceTimersByTimeAsync(1999);
  expect(request).toHaveBeenCalledTimes(3);
  await vi.advanceTimersByTimeAsync(1);
  expect(request).toHaveBeenCalledTimes(4);
});

it('waits for an existing delivery boundary and leaves failure retries to their owner', async () => {
  const request = vi.fn();
  let busy = true;
  const cooldown = new NeedsReplayCooldown(request, () => busy);
  cooldown.signal();
  cooldown.signal();
  expect(request).not.toHaveBeenCalled();
  busy = false;
  cooldown.flush();
  cooldown.settled(false);
  cooldown.signal();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(request).toHaveBeenCalledOnce();
  cooldown.settled(true);
  await vi.advanceTimersByTimeAsync(2000);
  expect(request).toHaveBeenCalledTimes(2);
});

it('cancels both dirty intent and timers', async () => {
  const request = vi.fn();
  const cooldown = new NeedsReplayCooldown(request, () => false);
  cooldown.signal();
  cooldown.signal();
  cooldown.settled(true);
  cooldown.cancel();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(request).toHaveBeenCalledOnce();
  cooldown.signal();
  expect(request).toHaveBeenCalledTimes(2);
});
