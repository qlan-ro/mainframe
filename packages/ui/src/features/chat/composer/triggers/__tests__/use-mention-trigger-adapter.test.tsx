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

/** A cache whose searches answer only when told to, in the order they were asked. */
function heldSearches() {
  vi.useFakeTimers({ toFake: ['Date'] });
  const answers: ((...names: string[]) => Promise<void>)[] = [];
  const searchFiles = () =>
    new Promise<FileResult[]>((resolve) => {
      answers.push(async (...names) => {
        resolve(names.map((name) => ({ name, path: name, type: 'file', exact: false })));
        await Promise.resolve();
        await Promise.resolve();
      });
    });
  const cache = createMentionCache({ searchFiles, getFileTree: async () => [], browseFilesystem: async () => [] });
  return { cache, answers, listed: () => cache.getItems('foo').map(({ label }) => label) };
}

it('waits for the first answer only, even when that found nothing', async () => {
  const { cache, answers } = heldSearches();
  cache.request('foo');
  expect(cache.isSearching('foo')).toBe(true);
  await answers[0]!();
  expect(cache.isSearching('foo')).toBe(false);

  vi.advanceTimersByTime(3000);
  cache.request('foo');
  expect(answers).toHaveLength(2);
  expect(cache.isSearching('foo')).toBe(false);
});

it('replaces a search that has not answered, without waiting again, and keeps the newer answer', async () => {
  const { cache, answers, listed } = heldSearches();
  cache.request('foo');
  cache.request('foo');
  expect(answers).toHaveLength(1);

  vi.advanceTimersByTime(6000);
  cache.request('foo');
  expect(answers).toHaveLength(2);
  expect(cache.isSearching('foo')).toBe(false);
  await answers[1]!('new.ts');
  await answers[0]!('late.ts');
  expect(listed()).toEqual(['new.ts']);
});

it('shows the late answer of a replaced search while the newer one still runs', async () => {
  const { cache, answers, listed } = heldSearches();
  cache.request('foo');
  vi.advanceTimersByTime(6000);
  cache.request('foo');
  await answers[0]!('late.ts');
  expect(listed()).toEqual(['late.ts']);

  // The newer one is still under way, so nothing asks a third time.
  vi.advanceTimersByTime(3000);
  cache.request('foo');
  expect(answers).toHaveLength(2);
  await answers[1]!('new.ts');
  expect(listed()).toEqual(['new.ts']);
});

it('limits changed files before typing and searches beyond the first five', async () => {
  const paths = Array.from({ length: 10 }, (_, i) => 'file' + i + '.ts');
  const cache = createMentionCache({
    sessionFiles: async () => paths,
    searchFiles: async () => paths.map((name) => ({ name, path: name, type: 'file' as const, exact: false })),
    getFileTree: async () => [],
    browseFilesystem: async () => [],
  });
  const { result } = renderHook(() => useMentionTriggerAdapter(cache));
  const names = async (query: string) => {
    await act(async () => void result.current.search!(query));
    return result.current.search!(query).map((item) => item.label);
  };
  expect(await names('')).toEqual(paths.slice(0, 5));
  expect(await names('file')).toEqual(paths);
});
