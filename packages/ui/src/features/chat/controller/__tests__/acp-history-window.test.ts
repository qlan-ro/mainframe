/** The window around a jump target: what it shows, how it scrolls, and how it stays true to the chat. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { HistoryAroundResult, SessionUpdate } from '@qlan-ro/mainframe-types';
import { useUiPrefs } from '@/store/ui-prefs';
import { around, historyRig, ids, turns, type HistoryRig } from './acp-history-kit';
import { chunk, deferred } from './acp-plane-kit';
import { CHAT_ID, flushMicrotasks } from './acp-test-kit';

const GONE: HistoryAroundResult = { hasBefore: false, hasAfter: false, stale: true };

beforeEach(() => {
  vi.stubGlobal('window', new EventTarget());
  useUiPrefs.setState({ transcriptScroller: 'plain', historyTurns: 2 });
});
afterEach(() => {
  vi.unstubAllGlobals();
  useUiPrefs.setState({ transcriptScroller: 'virtualized' });
});

/** A rig whose reader jumped to `a2`: turns 2 and 3 are on screen, 5 and 6 live. */
async function away(): Promise<HistoryRig> {
  const h = await historyRig();
  h.historyAround.mockResolvedValueOnce(around([2, 3]));
  expect(await h.history.load('a2')).toBe(true);
  return h;
}

it('opens around an item that is not loaded, leaving the live transcript to go on underneath', async () => {
  const h = await away();
  expect(h.historyAround.mock.calls).toEqual([[{ sessionId: CHAT_ID, itemId: 'a2', before: 50, after: 50 }]]);
  expect(h.historyPage).not.toHaveBeenCalled();
  expect(h.windowIds()).toEqual(ids(2, 3));
  expect(h.state()).toMatchObject({
    hasMore: true,
    loading: false,
    detached: { hasBefore: true, hasAfter: true, loadingAfter: false },
  });
  expect(h.published()).toEqual([]);

  h.events.length = 0;
  h.client.emitUpdate(CHAT_ID, chunk('a6', ' more'));
  for (const update of turns(7)) h.client.emitUpdate(CHAT_ID, update);
  h.turn('running');
  expect(h.liveIds()).toEqual(ids(5, 6, 7));
  expect(h.liveText()).toContain('answer 6 more');
  expect(h.events).toContainEqual({ type: 'run.started' });
  expect(h.events.filter(({ type }) => type === 'window.updated')).toEqual([]);

  expect(h.history.returnToTail()).toBe(true);
  expect(h.windowIds()).toBeNull();
  expect(h.history.returnToTail()).toBe(false);
});

it('fetches only for an item neither the window nor the tail holds', async () => {
  const h = await away();
  expect(await h.history.load('a3')).toBe(true);
  expect(h.historyAround).toHaveBeenCalledTimes(1);

  h.historyAround.mockResolvedValueOnce(around([1], { hasBefore: false }));
  expect(await h.history.load('a1')).toBe(true);
  expect(h.windowIds()).toEqual(ids(1));

  expect(await h.history.load('a6')).toBe(true);
  expect(h.history.isDetached).toBe(false);
  expect(h.windowIds()).toBeNull();
  expect(await h.history.load('a6')).toBe(true);
  expect(h.historyAround).toHaveBeenCalledTimes(2);

  h.historyAround.mockResolvedValueOnce(GONE);
  expect(await h.history.load('gone')).toBe(false);
  expect(h.history.isDetached).toBe(false);
});

it('closes when the chat is left', async () => {
  const h = await away();
  h.plane.detach();
  expect(h.history.isDetached).toBe(false);
});

it('keeps unchanged messages while paging and after returning to live updates', async () => {
  const h = await historyRig();
  h.client.emitUpdate(CHAT_ID, chunk('a6', ' more'));
  h.historyAround.mockResolvedValueOnce(around([2, 3])).mockResolvedValueOnce(around([3, 4]));
  await h.history.load('a2');
  await h.history.loadLater();
  h.history.returnToTail();
  h.client.emitUpdate(CHAT_ID, chunk('a6', ' again'));

  for (const [type, id] of [
    ['window.updated', 'a2'],
    ['transcript.updated', 'a5'],
  ] as const) {
    const messages = h.events.flatMap((event) => (event.type === type ? (event.messages ?? []) : []));
    const unchanged = messages.filter((message) => message.id === id);
    expect(unchanged).toHaveLength(2);
    expect(unchanged[1]).toBe(unchanged[0]);
  }
});

it('returns to the live transcript when the page anchor is gone', async () => {
  const h = await away();
  h.historyAround.mockResolvedValueOnce(GONE);
  expect(await h.history.loadLater()).toBe(false);
  expect(h.history.isDetached).toBe(false);
  expect(h.windowIds()).toBeNull();
});

it('ignores a late page after closing and reopening the same target', async () => {
  const h = await away();
  const page = deferred<HistoryAroundResult>();
  h.historyAround.mockReturnValueOnce(page.promise).mockResolvedValueOnce(rewritten());
  const pending = h.history.loadLater();
  h.history.returnToTail();
  expect(await h.history.load('a2')).toBe(true);

  page.resolve(around([3, 4]));
  expect(await pending).toBe(false);
  expect(h.windowIds()).toEqual(ids(2, 3));
  expect(h.windowText()).toContain('rewritten');
});

it.each<[string, () => Promise<HistoryRig>]>([
  [
    'on the virtualized list',
    () => {
      useUiPrefs.setState({ transcriptScroller: 'virtualized' });
      return historyRig();
    },
  ],
  ['on a daemon that cannot cut one', () => historyRig([5, 6], ['historyAround'])],
])('pages the whole way instead %s', async (_name, rig) => {
  const h = await rig();
  expect(await h.history.load('a3')).toBe(true);
  expect(h.historyAround).not.toHaveBeenCalled();
  expect(h.historyPage).toHaveBeenCalledTimes(1);
});

it.each([
  {
    name: 'cut to its newest page',
    missing: [],
    asked: [[{ sessionId: CHAT_ID, floorItemId: 'u5' }]],
    back: [3, 4, 5, 6],
  },
  {
    name: 'whole on a daemon that cannot trim',
    missing: ['historyTrim' as const],
    asked: [],
    back: [1, 2, 3, 4, 5, 6],
  },
])('leaves a live window that still pages when the reader returns: $name', async ({ missing, asked, back }) => {
  const h = await historyRig([3, 4, 5, 6], missing);
  h.historyAround.mockResolvedValue(around([1, 2], { hasBefore: false }));
  await h.history.load('a1');
  expect(h.historyTrim.mock.calls).toEqual(asked);

  h.history.returnToTail();
  expect(await h.history.load()).toBe(true);

  expect(h.state()?.error).toBeUndefined();
  expect(h.liveIds()).toEqual(ids(...back));
});

it('scrolls both ways from its ends, and back into the tail', async () => {
  const h = await away();
  h.historyAround.mockResolvedValueOnce(around([1, 2], { hasBefore: false }));
  await h.history.load();
  expect(h.historyAround).toHaveBeenLastCalledWith({ sessionId: CHAT_ID, itemId: 'u2', before: 100, after: 0 });
  expect(h.windowIds()).toEqual(ids(1, 2, 3));
  expect(h.state()).toMatchObject({ hasMore: false, detached: { hasBefore: false, hasAfter: true } });

  h.historyAround.mockResolvedValueOnce(around([3, 4, 5, 6], { hasAfter: false }));
  await h.history.loadLater();
  expect(h.historyAround).toHaveBeenLastCalledWith({ sessionId: CHAT_ID, itemId: 'a3', before: 0, after: 100 });
  expect(h.windowIds()).toEqual(ids(1, 2, 3, 4, 5, 6));
  expect(h.state()?.detached).toMatchObject({ hasAfter: false });

  expect(await h.history.loadLater()).toBe(true);
  expect(h.history.isDetached).toBe(false);
  expect(h.state()?.detached).toBeUndefined();
  expect(h.windowIds()).toBeNull();
});

it('scrolls down past a compaction and on to the turns after it', async () => {
  const h = await away();
  const compaction = {
    sessionUpdate: 'compaction_update',
    compactionId: 'compact',
    status: 'completed',
    _meta: { '_mainframe.dev': { containerId: 'compact' } },
  } satisfies SessionUpdate;
  const page = around([3, 4]);
  page.updates!.splice(2, 0, compaction);
  h.historyAround.mockResolvedValueOnce(page).mockResolvedValueOnce(around([4, 5]));

  expect(await h.history.loadLater()).toBe(true);
  expect(h.windowIds()).toEqual([...ids(2, 3), 'compact', ...ids(4)]);
  expect(await h.history.loadLater()).toBe(true);
  expect(h.windowIds()).toEqual([...ids(2, 3), 'compact', ...ids(4, 5)]);
});

it('pages the live window for an export without moving the reader, and shows its error only at the tail', async () => {
  const h = await away();
  expect(h.history.liveHistory).toMatchObject({ hasMore: true, floorItemId: 'u5' });
  expect(await h.history.loadLive()).toBe(true);
  expect(h.history.liveHistory).toMatchObject({ floorItemId: 'u3' });
  expect(h.liveIds()).toEqual(ids(3, 4, 5, 6));
  expect(h.windowIds()).toEqual(ids(2, 3));

  h.historyPage.mockImplementation(async (_params, apply) => apply({ hasMore: true, stale: true, floorItemId: 'u3' }));
  expect(await h.history.loadLive()).toBe(false);
  expect(h.state()?.detached).toBeDefined();
  expect(h.state()?.error).toBeUndefined();
  // Scrolling the window still works, and clears nothing that belongs to the tail.
  h.historyAround.mockResolvedValueOnce(around([1, 2]));
  expect(await h.history.load()).toBe(true);
  h.history.returnToTail();
  expect(h.state()?.error).toBe('The worker didn’t send them');
});

/** The same span with its last answer rewritten. */
function rewritten(): HistoryAroundResult {
  const result = around([2, 3]);
  result.updates!.splice(3, 1, { ...turns(3)[1]!, content: [{ type: 'text', text: 'rewritten' }] } as never);
  return { ...result, targetItemId: 'a2' };
}

it.each<[string, (h: HistoryRig) => void]>([
  ['the turn ends', (h) => h.history.resnapshot()],
  ['a resync replaces the live window', (h) => h.history.reset({ hasMore: true, floorItemId: 'u5' })],
])('fetches the span it shows again when %s', async (_name, change) => {
  const h = await away();
  h.historyAround.mockResolvedValueOnce(rewritten());

  change(h);
  await flushMicrotasks();

  expect(h.historyAround.mock.calls.slice(1)).toEqual([[{ sessionId: CHAT_ID, itemId: 'a2', before: 1, after: 2 }]]);
  expect(h.windowText()).toContain('rewritten');
  expect(h.history.isDetached).toBe(true);
});

it('fetches nothing again when none is open, and closes one whose target is gone', async () => {
  const h = await historyRig();
  h.history.resnapshot();
  expect(h.historyAround).not.toHaveBeenCalled();

  h.historyAround.mockResolvedValueOnce(around([2, 3])).mockResolvedValueOnce(GONE);
  await h.history.load('a2');
  h.history.resnapshot();
  await flushMicrotasks();
  expect(h.history.isDetached).toBe(false);
  expect(h.windowIds()).toBeNull();
});

it('runs one refresh at a time, and once more for what changed meanwhile', async () => {
  const h = await away();
  const first = deferred<HistoryAroundResult>();
  h.historyAround.mockReturnValueOnce(first.promise).mockResolvedValue(rewritten());
  h.history.resnapshot();
  h.history.resnapshot();
  h.history.resnapshot();
  await flushMicrotasks();
  expect(h.historyAround).toHaveBeenCalledTimes(2);

  first.resolve(rewritten());
  await flushMicrotasks();
  expect(h.historyAround).toHaveBeenCalledTimes(3);
});

it('drops a refresh of a window the reader has left for another', async () => {
  const h = await away();
  const refresh = deferred<HistoryAroundResult>();
  h.historyAround.mockReturnValueOnce(refresh.promise).mockResolvedValue(around([1], { hasBefore: false }));
  h.history.resnapshot();
  expect(await h.history.load('a1')).toBe(true);

  refresh.resolve(rewritten());
  await flushMicrotasks();

  expect(h.windowText()).not.toContain('rewritten');
  expect(h.windowIds()).toEqual(ids(1));
});

it('measures again when scrolling added rows during the refresh', async () => {
  const h = await away();
  const step = deferred<HistoryAroundResult>();
  const refresh = deferred<HistoryAroundResult>();
  h.historyAround
    .mockReturnValueOnce(step.promise)
    .mockReturnValueOnce(refresh.promise)
    .mockResolvedValueOnce({ ...around([1, 2, 3], { hasBefore: false }), targetItemId: 'a2' });
  const stepping = h.history.load();
  h.history.resnapshot();
  step.resolve(around([1, 2], { hasBefore: false }));
  await stepping;

  refresh.resolve(rewritten());
  await flushMicrotasks();

  expect(h.historyAround.mock.calls.slice(3)).toEqual([[{ sessionId: CHAT_ID, itemId: 'a2', before: 3, after: 2 }]]);
  expect(h.windowIds()).toEqual(ids(1, 2, 3));
});
