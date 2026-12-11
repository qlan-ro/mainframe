// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useToday } from '../use-today';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 10, 23, 23, 58));
});
afterEach(() => vi.useRealTimers());

it('re-renders with the next day at midnight, and at no other time', () => {
  const renders: number[] = [];
  renderHook(() => renders.push(new Date(useToday()).getDate()));
  act(() => void vi.advanceTimersByTime(90_000));
  expect(renders).toEqual([23]);
  act(() => void vi.advanceTimersByTime(60_000));
  expect(renders).toEqual([23, 24]);
});
