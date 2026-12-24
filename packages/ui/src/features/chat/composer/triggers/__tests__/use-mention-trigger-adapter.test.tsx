import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { FileResult } from '@/lib/api/files';
import { createMentionCache } from '../mention-adapter';
import { useMentionTriggerAdapter } from '../use-mention-trigger-adapter';

afterEach(() => vi.useRealTimers());

function searchingCache() {
  let answer!: (files: FileResult[]) => void;
  const found = new Promise<FileResult[]>((resolve) => (answer = resolve));
  const cache = createMentionCache({
    searchFiles: () => found,
    getFileTree: async () => [],
    browseFilesystem: async () => [],
  });
  cache.request('foo');
  return { cache, answer: () => act(async () => answer([])) };
}

// `useTriggerField` re-lists on adapter identity alone.
it('hands out a new adapter when its cache has an answer, and at no other time', async () => {
  const [old, current] = [searchingCache(), searchingCache()];
  const { result, rerender } = renderHook(({ cache }) => useMentionTriggerAdapter(cache), { initialProps: old });
  rerender(current);
  const adapter = result.current;
  rerender(current);
  await old.answer();
  expect(result.current).toBe(adapter);
  await current.answer();
  expect(result.current).not.toBe(adapter);
});

it('lists the files there are now when the same text is typed again', async () => {
  vi.useFakeTimers();
  const file = (name: string): FileResult => ({ name, path: `src/${name}`, type: 'file', exact: false });
  let files = [file('foo-old.ts')];
  const cache = createMentionCache({
    searchFiles: async () => files,
    getFileTree: async () => [],
    browseFilesystem: async () => [],
  });
  const { result } = renderHook(() => useMentionTriggerAdapter(cache));
  const typeFoo = async () => {
    await act(async () => void result.current.search!('foo'));
    return result.current.search!('foo').map(({ label }) => label);
  };
  expect(await typeFoo()).toEqual(['foo-old.ts']);

  files = [file('foo-new.ts'), file('foo-too.ts')];
  vi.advanceTimersByTime(60_000);
  expect(await typeFoo()).toEqual(['foo-new.ts', 'foo-too.ts']);

  const adapter = result.current;
  files = [...files].reverse();
  vi.advanceTimersByTime(60_000);
  expect(await typeFoo()).toEqual(['foo-new.ts', 'foo-too.ts']);
  expect(result.current).toBe(adapter);
});
