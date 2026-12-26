// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { PreviewHandle } from '@qlan-ro/mainframe-types';
import { usePageResponse } from '../use-page-response';

afterEach(() => {
  vi.useRealTimers();
});

it.each([
  ['http://localhost:9000/', true],
  ['https://example.com/', false],
] as const)('retries only visible, blank local pages after a timeout for %s', (url, local) => {
  vi.useFakeTimers();
  let report!: (url: string) => void;
  const retryIfBlank = vi.fn().mockResolvedValue(undefined);
  const handle = {
    compositesAboveDom: true,
    retryIfBlank,
    onNavigate: (f: typeof report) => {
      report = f;
      return () => {};
    },
  } as unknown as PreviewHandle;
  const { result, rerender, unmount } = renderHook((visible) => usePageResponse(handle, url, visible), {
    initialProps: true,
  });
  act(() => vi.advanceTimersByTime(12000));
  expect(result.current.failed).toBe(true);
  rerender(false);
  act(() => vi.advanceTimersByTime(5000));
  expect(retryIfBlank).not.toHaveBeenCalled();
  rerender(true);
  act(() => vi.advanceTimersByTime(4000));
  expect(retryIfBlank).toHaveBeenCalledTimes(local ? 1 : 0);
  act(() => report(url));
  expect(result.current.failed).toBe(false);
  act(() => vi.advanceTimersByTime(8000));
  expect(retryIfBlank).toHaveBeenCalledTimes(local ? 1 : 0);
  unmount();
});
