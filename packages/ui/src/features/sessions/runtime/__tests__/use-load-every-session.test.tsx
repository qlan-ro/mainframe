import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

const threads = vi.hoisted(() => ({ reload: vi.fn() }));
vi.mock('@assistant-ui/react', () => ({ useAui: () => ({ threads }) }));

import { resetSessionListLoadState, useSessionListLoadState } from '../list-load-state';
import { useLoadEverySession } from '../use-load-every-session';

beforeEach(() => {
  vi.clearAllMocks();
  resetSessionListLoadState();
});

it('asks for every session once the newest are in, and not again once it has them', () => {
  renderHook(() => useLoadEverySession());
  act(() => useSessionListLoadState.setState({ pending: true, more: true }));
  expect(threads.reload).not.toHaveBeenCalled();

  act(() => useSessionListLoadState.setState({ pending: false, loaded: true }));
  expect(threads.reload).toHaveBeenCalledTimes(1);
  // The daemon reads the limit as an unsigned 32-bit number.
  expect(useSessionListLoadState.getState().limit).toBe(4294967295);

  act(() => useSessionListLoadState.setState({ pending: true }));
  act(() => useSessionListLoadState.setState({ pending: false, more: false }));
  expect(threads.reload).toHaveBeenCalledTimes(1);
});

it('leaves a list that came whole alone', () => {
  renderHook(() => useLoadEverySession());
  act(() => useSessionListLoadState.setState({ loaded: true, more: false }));
  expect(threads.reload).not.toHaveBeenCalled();
});

it('leaves a failed request to the retry or the reconnect', () => {
  renderHook(() => useLoadEverySession());
  act(() => useSessionListLoadState.setState({ loaded: true, more: true }));
  expect(threads.reload).toHaveBeenCalledTimes(1);

  act(() => useSessionListLoadState.getState().markPending());
  act(() => useSessionListLoadState.getState().setFailed(true));
  expect(threads.reload).toHaveBeenCalledTimes(1);

  act(() => useSessionListLoadState.getState().markPending());
  act(() => useSessionListLoadState.setState({ pending: false, failed: false, more: false }));
  expect(threads.reload).toHaveBeenCalledTimes(1);
});
