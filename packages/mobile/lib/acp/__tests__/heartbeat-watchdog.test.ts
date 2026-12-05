import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { HeartbeatWatchdog } from '../heartbeat-watchdog';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('HeartbeatWatchdog sequence gaps', () => {
  it('stays quiet on the first heartbeat, whatever its sequence', () => {
    const onGap = vi.fn();
    new HeartbeatWatchdog(1_000, onGap).observe(42);

    expect(onGap).not.toHaveBeenCalled();
  });

  it('stays quiet on consecutive sequences', () => {
    const onGap = vi.fn();
    const watchdog = new HeartbeatWatchdog(1_000, onGap);

    watchdog.observe(1);
    watchdog.observe(2);
    watchdog.observe(3);

    expect(onGap).not.toHaveBeenCalled();
  });

  it('fires once when the sequence jumps by more than one', () => {
    const onGap = vi.fn();
    const watchdog = new HeartbeatWatchdog(1_000, onGap);

    watchdog.observe(1);
    watchdog.observe(4);

    expect(onGap).toHaveBeenCalledTimes(1);
  });

  it('resumes quietly from the new sequence after a gap', () => {
    const onGap = vi.fn();
    const watchdog = new HeartbeatWatchdog(1_000, onGap);

    watchdog.observe(1);
    watchdog.observe(4);
    watchdog.observe(5);

    expect(onGap).toHaveBeenCalledTimes(1);
  });

  it('treats a lower sequence than the last one as no gap', () => {
    const onGap = vi.fn();
    const watchdog = new HeartbeatWatchdog(1_000, onGap);

    watchdog.observe(9);
    watchdog.observe(1);

    expect(onGap).not.toHaveBeenCalled();
  });
});

describe('HeartbeatWatchdog silence', () => {
  it('becomes stale at two intervals and clears staleness on a heartbeat', () => {
    const watchdog = new HeartbeatWatchdog(1_000, vi.fn());

    watchdog.arm();
    expect(watchdog.stale).toBe(false);
    vi.advanceTimersByTime(1_999);
    expect(watchdog.stale).toBe(false);
    vi.advanceTimersByTime(1);
    expect(watchdog.stale).toBe(true);
    watchdog.observe(1);
    expect(watchdog.stale).toBe(false);
  });

  it('fires after two intervals of silence and not a millisecond earlier', () => {
    const onGap = vi.fn();
    const watchdog = new HeartbeatWatchdog(1_000, onGap);

    watchdog.arm();
    vi.advanceTimersByTime(1_999);
    expect(onGap).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(onGap).toHaveBeenCalledTimes(1);
  });

  it('rearms and keeps firing every two intervals while the socket stays wedged', () => {
    const onGap = vi.fn();
    const watchdog = new HeartbeatWatchdog(1_000, onGap);

    watchdog.arm();
    vi.advanceTimersByTime(6_000);

    expect(onGap).toHaveBeenCalledTimes(3);
  });

  it('restarts the silence clock on every heartbeat', () => {
    const onGap = vi.fn();
    const watchdog = new HeartbeatWatchdog(1_000, onGap);

    watchdog.arm();
    vi.advanceTimersByTime(1_500);
    watchdog.observe(1);
    vi.advanceTimersByTime(1_500);
    expect(onGap).not.toHaveBeenCalled();

    vi.advanceTimersByTime(500);
    expect(onGap).toHaveBeenCalledTimes(1);
  });

  it('goes quiet after stop()', () => {
    const onGap = vi.fn();
    const watchdog = new HeartbeatWatchdog(1_000, onGap);

    watchdog.arm();
    watchdog.stop();
    vi.advanceTimersByTime(10_000);

    expect(onGap).not.toHaveBeenCalled();
  });

  it('is silent until armed or fed a heartbeat', () => {
    const onGap = vi.fn();
    new HeartbeatWatchdog(1_000, onGap);

    vi.advanceTimersByTime(10_000);

    expect(onGap).not.toHaveBeenCalled();
  });
});
