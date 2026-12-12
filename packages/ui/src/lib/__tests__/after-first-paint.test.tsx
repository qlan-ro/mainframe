import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import {
  FALLBACK_MS,
  markFirstTranscriptShown,
  openAfterFirstPaintForTests,
  resetAfterFirstPaint,
  useAfterFirstPaint,
} from '../after-first-paint';

const advance = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

beforeEach(() => {
  vi.useFakeTimers();
  resetAfterFirstPaint();
});

afterEach(() => {
  vi.useRealTimers();
  openAfterFirstPaintForTests();
});

it('opens for every reader two frames after the first transcript, and stays open for later mounts', () => {
  const first = renderHook(() => useAfterFirstPaint());
  const second = renderHook(() => useAfterFirstPaint());
  act(() => markFirstTranscriptShown());
  expect(first.result.current).toBe(false);
  advance(16);
  expect(first.result.current).toBe(false);
  advance(40);
  expect([first.result.current, second.result.current]).toEqual([true, true]);
  expect(renderHook(() => useAfterFirstPaint()).result.current).toBe(true);
});

it('opens by itself when there is no transcript to show', () => {
  const { result } = renderHook(() => useAfterFirstPaint());
  advance(FALLBACK_MS - 1);
  expect(result.current).toBe(false);
  advance(1);
  expect(result.current).toBe(true);
});
