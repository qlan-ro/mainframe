// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { STOP_SETTLE_TIMEOUT_MS, useStopRun } from '../useStopRun';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('useStopRun', () => {
  it('is not stopping until Stop is tapped, then interrupts once', () => {
    const interrupt = vi.fn();
    const { result } = renderHook(() => useStopRun('c1', true, interrupt));
    expect(result.current.isStopping).toBe(false);

    act(() => result.current.stop());
    act(() => result.current.stop());

    expect(result.current.isStopping).toBe(true);
    expect(interrupt).toHaveBeenCalledTimes(1);
  });

  it('stays stopping until the run settles', () => {
    const { result, rerender } = renderHook(({ working }) => useStopRun('c1', working, vi.fn()), {
      initialProps: { working: true },
    });
    act(() => result.current.stop());

    rerender({ working: false });
    expect(result.current.isStopping).toBe(false);

    rerender({ working: true });
    expect(result.current.isStopping).toBe(false);
  });

  it('offers Stop again when the run never settles', () => {
    const interrupt = vi.fn();
    const { result } = renderHook(() => useStopRun('c1', true, interrupt));
    act(() => result.current.stop());

    act(() => vi.advanceTimersByTime(STOP_SETTLE_TIMEOUT_MS));
    expect(result.current.isStopping).toBe(false);

    act(() => result.current.stop());
    expect(interrupt).toHaveBeenCalledTimes(2);
  });

  it('forgets a stop requested on another chat', () => {
    const { result, rerender } = renderHook(({ id }) => useStopRun(id, true, vi.fn()), { initialProps: { id: 'c1' } });
    act(() => result.current.stop());

    rerender({ id: 'c2' });

    expect(result.current.isStopping).toBe(false);
  });
});
