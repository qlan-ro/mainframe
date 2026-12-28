// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { PreviewHandle } from '@qlan-ro/mainframe-types';
import { usePageResponse } from '../use-page-response';

let report!: (url: string) => void;
const ask = vi.fn<() => Promise<Response>>();
const retryIfBlank = vi.fn(async () => undefined);
const handle = {
  compositesAboveDom: true,
  retryIfBlank,
  onNavigate: (f: typeof report) => {
    report = f;
    return () => {};
  },
} as unknown as PreviewHandle;
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const open = (url: string) => renderHook((visible) => usePageResponse(handle, url, visible), { initialProps: true });

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', ask);
  ask.mockReset().mockRejectedValue(new TypeError('refused'));
  retryIfBlank.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('says within seconds that no local server listens, and opens the page once one does', async () => {
  const { result, rerender } = open('http://localhost:9000/');
  await wait(1000);
  expect(result.current).toMatchObject({ failed: true, reopens: true });
  await wait(6000);
  expect(retryIfBlank).not.toHaveBeenCalled();

  ask.mockResolvedValue(new Response());
  rerender(false);
  await wait(6000);
  expect(retryIfBlank).not.toHaveBeenCalled();
  rerender(true);
  await wait(2000);
  expect(retryIfBlank).toHaveBeenCalledExactlyOnceWith('http://localhost:9000/');
  act(() => report('http://localhost:9000/'));
  expect(result.current.failed).toBe(false);
  await wait(8000);
  expect(retryIfBlank).toHaveBeenCalledTimes(1);
});

it.each([
  ['a slow local server', 'http://localhost:9000/', true],
  ['another address', 'https://example.com/', false],
])('gives %s 12 seconds', async (_name, url, reopens) => {
  ask.mockReturnValue(new Promise(() => {}));
  const { result } = open(url);
  await wait(11_000);
  expect(result.current.failed).toBe(false);
  await wait(1000);
  expect(result.current).toMatchObject({ failed: true, reopens });
  await wait(8000);
  expect(retryIfBlank).not.toHaveBeenCalled();
});

it('believes the page over a server that refuses to be asked', async () => {
  const { result } = open('http://localhost:9000/');
  act(() => report('http://localhost:9000/'));
  await wait(20_000);
  expect(result.current.failed).toBe(false);
});
