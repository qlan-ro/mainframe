import { beforeEach, expect, it, vi } from 'vitest';
import type { HistoryPageResult } from '@qlan-ro/mainframe-types';
import {
  abandonSubagentPage,
  historyKey,
  loadSubagentPage,
  releaseSubagentHistory,
  useSubagentHistoryStore,
  type LoadSide,
} from '../subagent-history-store';
import { PAGE, fakeSubagentPager } from './subagent-pager';

const key = historyKey('chat', 'agent');
const entry = () => useSubagentHistoryStore.getState().entries.get(key)!;
/** The pages held, `[0, 3]` for the first three. */
const pages = () => {
  const ids = entry().messages.map(({ id }) => Number(id.slice(1)));
  expect(ids).toEqual(ids.map((_, at) => ids[0]! + at));
  expect(entry().accumulator.itemsInOrder).toHaveLength(ids.length);
  return [ids[0]! / PAGE, (ids[ids.length - 1]! + 1) / PAGE];
};
/** Opens a sub-agent six pages long, which holds three at most. */
async function opened() {
  const { request } = fakeSubagentPager(PAGE * 6);
  await loadSubagentPage(key, request);
  expect(pages()).toEqual([5, 6]);
  return {
    request,
    async load(side: LoadSide, times = 1) {
      for (; times > 0; times--) {
        const held = new Map(entry().messages.map((message) => [message.id, message]));
        await loadSubagentPage(key, request, side);
        // A row a page leaves untouched keeps its message object, so it does not render again.
        for (const { id } of entry().messages) if (held.has(id)) expect(entry().messages).toContain(held.get(id));
        expect(pages()[1]! - pages()[0]!).toBeLessThanOrEqual(3);
      }
      return pages();
    },
  };
}

beforeEach(() => releaseSubagentHistory('chat'));

it('holds three pages while paging up, down, and up again over pages it dropped, each fetched exactly', async () => {
  const { request, load } = await opened();
  expect(await load('older', 5)).toEqual([0, 3]);
  expect(entry()).toMatchObject({ before: undefined, later: true });
  expect(await load('newer', 2)).toEqual([2, 5]);
  expect(await load('older')).toEqual([1, 4]);
  expect(await load('newer', 2)).toEqual([3, 6]);
  expect(entry()).toMatchObject({ before: 'm120', later: false });
  expect(request.mock.calls).toEqual([
    [],
    ...[['m200'], ['m160'], ['m120'], ['m80'], ['m40']],
    ...[
      ['m160', 'm120'],
      ['m200', 'm160'],
    ],
    ['m80', 'm40'],
    // The newest page is the one the daemon cuts from the end.
    ...[['m200', 'm160'], [undefined]],
  ]);
});

it('goes on from a page it did not know above, and opens again for one it did not know below', async () => {
  const { request, load } = await opened();
  await load('older', 5);
  await load('newer');
  const cutAt = (id: string): HistoryPageResult => ({
    hasMore: true,
    floorItemId: id,
    updates: [{ sessionUpdate: 'agent_message', messageId: id, content: [{ type: 'text', text: 'cut' }] }],
  });
  request.mockResolvedValueOnce(cutAt('m39'));
  await loadSubagentPage(key, request, 'older');
  expect(entry()).toMatchObject({ before: 'm39', later: true });
  await loadSubagentPage(key, request, 'older');
  expect(request).toHaveBeenLastCalledWith('m39');

  request.mockResolvedValueOnce(cutAt('elsewhere'));
  await loadSubagentPage(key, request, 'newer');
  expect(request).toHaveBeenLastCalledWith();
  expect(pages()).toEqual([5, 6]);
});

it('coalesces settlement refreshes and fetches again after the pending snapshot', async () => {
  let resolveSnapshot!: (page: HistoryPageResult) => void;
  const stale = new Promise<HistoryPageResult>((resolve) => {
    resolveSnapshot = resolve;
  });
  const request = vi.fn().mockReturnValueOnce(stale).mockResolvedValue({ hasMore: false });
  const initial = loadSubagentPage(key, request);
  void loadSubagentPage(key, request, 'open', true);
  void loadSubagentPage(key, request, 'open', true);
  expect(request).toHaveBeenCalledTimes(1);
  resolveSnapshot({ hasMore: false });
  await initial;
  expect(request).toHaveBeenCalledTimes(2);
});

it('ignores the answer to a page it gave up on, however far the reader went meanwhile', async () => {
  const { request, load } = await opened();
  await load('older', 5);
  await load('newer', 2);
  const answers = request.getMockImplementation()!;
  let answer!: () => void;
  const late = new Promise<void>((resolve) => (answer = resolve));
  request.mockImplementationOnce((...cursor) => late.then(() => answers(...cursor)));
  const abandoned = loadSubagentPage(key, request, 'newer');
  abandonSubagentPage(key);
  expect(await load('newer')).toEqual([3, 6]);
  expect(await load('older', 3)).toEqual([0, 3]);

  answer();
  await abandoned;

  expect(await load('newer')).toEqual([1, 4]);
});
