/** The live window: cutting it back to its newest page. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { HistoryPageResult, SessionUpdate } from '@qlan-ro/mainframe-types';
import { userMessageWireId } from '@qlan-ro/mainframe-client-core/transcript/view-model/entity-key';
import { HISTORY_TURNS_DEFAULT, useUiPrefs } from '@/store/ui-prefs';
import { around, historyRig, ids, turns, type HistoryRig } from './acp-history-kit';
import { chunk, deferred } from './acp-plane-kit';
import { CHAT_ID, flushMicrotasks } from './acp-test-kit';

const GROWN = [1, 2, 3, 4, 5, 6];

beforeEach(() => {
  vi.stubGlobal('window', new EventTarget());
  useUiPrefs.setState({ transcriptScroller: 'plain', historyTurns: 2 });
});
afterEach(() => {
  vi.unstubAllGlobals();
  useUiPrefs.setState({ transcriptScroller: 'virtualized', historyTurns: HISTORY_TURNS_DEFAULT });
});

const inContainer = (containerId: string, meta: object = {}) => ({
  _meta: { '_mainframe.dev': { containerId, ...meta } },
});

it('cuts the window back to its newest page on both sides, and pages the rest back in', async () => {
  const h = await historyRig(GROWN);
  expect(await h.history.trim()).toBe(true);
  expect(h.liveIds()).toEqual(ids(5, 6));
  expect(h.state()).toMatchObject({ hasMore: true, floorItemId: 'u5', loading: false });
  expect(h.historyTrim.mock.calls).toEqual([[{ sessionId: CHAT_ID, floorItemId: 'u5' }]]);

  h.events.length = 0;
  expect(await h.history.trim()).toBe(false);
  expect(h.events).toEqual([]);
  // A late update to a trimmed item is no reason to resync.
  h.client.emitUpdate(CHAT_ID, chunk('a3', ' late'));
  await flushMicrotasks();
  expect(h.liveIds()).toEqual(ids(5, 6));
  expect(h.liveText()).not.toContain('late');
  expect(h.client.resumeCalls).toHaveLength(1);

  expect(await h.history.load()).toBe(true);
  expect(h.historyPage.mock.calls[0]![0]).toMatchObject({ before: 'u5', turns: 2 });
  expect(h.liveIds()).toEqual(ids(3, 4, 5, 6));
  expect(h.state()).toMatchObject({ hasMore: true, floorItemId: 'u3' });
  h.client.emitUpdate(CHAT_ID, chunk('a3', '!'));
  expect(h.liveText()).toContain('answer 3!');
});

it('cuts very long turns before the count, and always keeps the newest two', async () => {
  useUiPrefs.setState({ historyTurns: 5 });
  const long = (turn: number) => [
    ...turns(turn),
    ...Array.from({ length: 600 }, (_, step) => chunk(`a${turn}-${step}`, 'step')),
  ];
  const h = await historyRig([]);
  for (const update of [1, 2, 3, 4].flatMap(long)) h.client.emitUpdate(CHAT_ID, update);
  h.history.reset({ hasMore: false, floorItemId: 'u1' });

  expect(await h.history.trim()).toBe(true);

  expect(h.liveIds()?.[0]).toBe('u3');
  expect(h.liveIds()).toHaveLength(1204);
});

it('keeps older turns until the rows that stay may start at one', async () => {
  const h = await historyRig(GROWN);
  const asked: string[] = [];

  const trimmed = await h.history.trim((start) => {
    asked.push(start);
    return start === 'u3';
  });

  expect(trimmed).toBe(true);
  expect(asked).toEqual(['u5', 'u4', 'u3']);
  expect(h.liveIds()).toEqual(ids(3, 4, 5, 6));
  expect(h.historyTrim.mock.calls).toEqual([[{ sessionId: CHAT_ID, floorItemId: 'u3' }]]);
});

it('asks about a turn by the message on screen, not by its wire ID', async () => {
  const h = await historyRig([1, 2, 3, 4]);
  const sent = (containerId: string): SessionUpdate => ({
    sessionUpdate: 'user_message',
    messageId: userMessageWireId(containerId),
    content: [{ type: 'text', text: 'sent' }],
    ...inContainer(containerId),
  });
  h.client.emitUpdate(CHAT_ID, sent('m5'));
  h.client.emitUpdate(CHAT_ID, sent('m6'));

  expect(await h.history.trim((messageId) => messageId === 'm5')).toBe(true);

  expect(h.liveIds()).toEqual(['m5', 'm6']);
});

it.each<[string, (h: HistoryRig) => Promise<boolean>]>([
  ['the export', (h) => h.history.loadLive()],
  ['the reader', (h) => h.history.load()],
])('gives %s the page it asks for while the window is being cut', async (_name, load) => {
  const h = await historyRig(GROWN);
  const accepted = deferred<HistoryPageResult>();
  h.historyTrim.mockReturnValueOnce(accepted.promise);
  const trimmed = h.history.trim();
  const loaded = load(h);

  h.daemon.floor = 'u5';
  await accepted.resolve({ hasMore: true, floorItemId: 'u5' });

  expect(await trimmed).toBe(true);
  expect(await loaded).toBe(true);
  expect(h.liveIds()).toEqual(ids(3, 4, 5, 6));
});

it.each<[string, (h: HistoryRig) => void]>([
  ['the daemon cannot raise its floor', (h) => void delete h.client.mainframeCapabilities!.historyTrim],
  [
    'the daemon refuses to',
    (h) => h.historyTrim.mockResolvedValueOnce({ hasMore: true, floorItemId: 'u1', stale: true }),
  ],
  [
    'a page is on its way',
    (h) => {
      h.history.reset({ hasMore: true, floorItemId: 'u1' });
      h.historyPage.mockReturnValueOnce(new Promise(() => {}));
      void h.history.load();
    },
  ],
])('keeps the window whole when %s', async (_name, arrange) => {
  const h = await historyRig(GROWN);
  arrange(h);

  expect(await h.history.trim()).toBe(false);

  expect(h.published()).toEqual([]);
});

it.each<[string, SessionUpdate, number, string[]]>([
  [
    'does not count a steered message as a turn',
    {
      sessionUpdate: 'user_message',
      messageId: 'u7',
      content: [{ type: 'text', text: 'steer' }],
      ...inContainer('u7', { messageMeta: { steered: true } }),
    },
    6,
    [...ids(5, 6), 'u7'],
  ],
  [
    'keeps the compaction divider that leads the oldest kept turn',
    {
      sessionUpdate: 'agent_message',
      messageId: 'divider',
      content: [{ type: 'text', text: 'compacted' }],
      ...inContainer('divider', { compaction: { origin: 'idle', requestId: 'r', sessionGeneration: 'g' } }),
    },
    4,
    ['divider', ...ids(5, 6)],
  ],
])('%s', async (_name, extra, after, kept) => {
  const h = await historyRig(GROWN.slice(0, after));
  for (const update of [extra, ...turns(...GROWN.slice(after))]) h.client.emitUpdate(CHAT_ID, update);

  await h.history.trim();

  expect(h.liveIds()).toEqual(kept);
  expect(h.state()).toMatchObject({ floorItemId: kept[0] });
});

it.each<[string, (h: HistoryRig) => Promise<boolean>, (h: HistoryRig) => void]>([
  [
    'a reload came first',
    (h) => h.history.trim(),
    // A send or a resync.
    (h) => h.history.reset({ hasMore: true, floorItemId: 'u1' }),
  ],
  ['the reader came back from the jump that asked for it', (h) => h.history.load('a1'), (h) => h.history.invalidate()],
])('applies a cut the daemon accepted even though %s', async (_name, start, meanwhile) => {
  const h = await historyRig([3, 4, 5, 6]);
  h.historyAround.mockResolvedValue(around([1, 2], { hasBefore: false }));
  const accepted = deferred<HistoryPageResult>();
  h.historyTrim.mockReturnValueOnce(accepted.promise);
  const started = start(h);
  await flushMicrotasks();
  expect(h.historyTrim).toHaveBeenCalledOnce();

  meanwhile(h);
  h.daemon.floor = 'u5';
  accepted.resolve({ hasMore: true, floorItemId: 'u5' });
  await started;

  expect(h.history.isDetached).toBe(false);
  expect(h.liveIds()).toEqual(ids(5, 6));
  expect(await h.history.load()).toBe(true);
  expect(h.liveIds()).toEqual(ids(3, 4, 5, 6));
  expect(h.state()?.error).toBeUndefined();
});
