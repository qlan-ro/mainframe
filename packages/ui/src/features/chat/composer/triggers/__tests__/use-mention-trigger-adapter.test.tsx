import { act, renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import type { FileResult } from '@/lib/api/files';
import { createMentionCache } from '../mention-adapter';
import { useMentionTriggerAdapter } from '../use-mention-trigger-adapter';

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
