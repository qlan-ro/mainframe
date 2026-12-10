import { expect, it, vi } from 'vitest';
import type { HistoryAroundParams, HistoryAroundResult } from '@qlan-ro/mainframe-types';
import { AroundWindow, type AroundHost } from '../../src/controller/acp-history-around';

/** A window opened on `T` that shows `span` items around it, its requests then answered with `answers`. */
async function recut(span: { before: number; after: number }, answers: Partial<HistoryAroundResult>[]) {
  const historyAround = vi.fn<(params: HistoryAroundParams) => Promise<HistoryAroundResult>>();
  const answer = (partial: Partial<HistoryAroundResult>) =>
    historyAround.mockResolvedValueOnce({ hasBefore: false, hasAfter: false, ...partial });
  const show = vi.fn();
  const client = { connectionGeneration: 0, historyAround };
  const host = {
    chatId: () => 'chat',
    client: () => client,
    active: () => true,
    generation: () => 0,
    begin: vi.fn(),
    fail: vi.fn(),
    end: vi.fn(),
    trimLive: async () => true,
    show,
    extendShown: vi.fn(),
    span: () => span,
    leave: vi.fn(),
    changed: vi.fn(),
  } as unknown as AroundHost;
  const window = new AroundWindow(host);
  answer({ firstItemId: 'f0', lastItemId: 'l0', targetItemId: 'T' });
  await window.open('T');
  historyAround.mockClear();
  show.mockClear();
  answers.forEach(answer);
  await window.resnapshot();
  const requests = historyAround.mock.calls.map(([params]) => [params.itemId, params.before, params.after]);
  return { requests, shown: show.mock.calls, state: window.state };
}

it('cutting a window again covers the span it showed even when that is more than one request returns', async () => {
  const { requests, shown, state } = await recut({ before: 450, after: 30 }, [
    { firstItemId: 'f1', lastItemId: 'l1', targetItemId: 'T', hasBefore: true, hasAfter: true },
    { firstItemId: 'f2', lastItemId: 'f1', hasBefore: true },
    { firstItemId: 'f3', lastItemId: 'f2' },
  ]);
  // The target, 200 above and 30 below; then the rest above, from the new first item.
  expect(requests).toEqual([
    ['T', 200, 30],
    ['f1', 200, 0],
    ['f2', 50, 0],
  ]);
  expect(shown).toHaveLength(1);
  expect(shown[0]![1]).toHaveLength(2);
  expect(state).toMatchObject({ firstItemId: 'f3', hasBefore: false, lastItemId: 'l1', hasAfter: true });
});

it('cutting a window again does not ask for more above than it held', async () => {
  const { requests } = await recut({ before: 120, after: 80 }, [
    { firstItemId: 'f', lastItemId: 'l', targetItemId: 'T', hasBefore: true },
  ]);
  expect(requests).toEqual([['T', 120, 80]]);
});
