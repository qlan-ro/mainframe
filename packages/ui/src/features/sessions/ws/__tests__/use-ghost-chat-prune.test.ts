// @vitest-environment jsdom
import { expect, it, onTestFinished, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { SessionItem } from '../../view-model/chat-to-thread-custom';
import { markChatDiscarded, getDiscardedChatIds } from '../../runtime/ghost-chat-queue';
import { takeLocalOnlyRemoval } from '../../runtime/archive-confirm-bridge';
import { useGhostChatPrune } from '../use-ghost-chat-prune';

const flush = () => act(async () => {});
const pending = () => [...getDiscardedChatIds()];

/** `remove` stands for aui's delete of the list entry. */
function prune(remove: (id: string) => unknown) {
  const threads = { item: ({ id }: { id: string }) => ({ delete: () => remove(id) }) };
  const { rerender } = renderHook(
    ({ ids }) =>
      useGhostChatPrune(
        ids.map((id) => ({ id }) as SessionItem),
        threads,
      ),
    {
      initialProps: { ids: ['chat-2'] },
    },
  );
  return async (...ids: string[]) => {
    rerender({ ids });
    await flush();
  };
}

it('removes a discarded chat once it is listed, locally only, and forgets it when that is done', async () => {
  markChatDiscarded('chat-1');
  let done = () => {};
  let localOnly = false;
  const remove = vi.fn((id: string) => {
    localOnly = takeLocalOnlyRemoval(id);
    return new Promise<void>((resolve) => (done = resolve));
  });
  const list = prune(remove);
  await flush();
  expect(remove).not.toHaveBeenCalled();
  expect(pending()).toEqual(['chat-1']);

  await list('chat-1', 'chat-2');
  await list('chat-1', 'chat-2', 'chat-3'); // the first delete is still on its way
  expect(remove).toHaveBeenCalledExactlyOnceWith('chat-1');
  expect(localOnly).toBe(true);
  expect(pending()).toEqual(['chat-1']);

  done();
  await flush();
  expect(pending()).toEqual([]);
});

it('tries again after a failed delete, and leaves no local-only flag behind', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  onTestFinished(() => warn.mockRestore());
  markChatDiscarded('chat-1');
  const remove = vi.fn().mockRejectedValueOnce(new Error('thread not found while deleting it'));
  const list = prune(remove);
  await list('chat-1');
  expect(takeLocalOnlyRemoval('chat-1')).toBe(false);
  expect(pending()).toEqual(['chat-1']);

  await list('chat-1', 'chat-3');
  expect(remove).toHaveBeenCalledTimes(2);
  expect(pending()).toEqual([]);
});
