/** The live window: paging earlier turns in, and cutting it back to its newest page. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { HistoryPageResult, SessionUpdate } from '@qlan-ro/mainframe-types';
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

it('loads through to an item once, in pages of the turns the setting says, and resumes from the new floor', async () => {
  useUiPrefs.setState({ historyTurns: HISTORY_TURNS_DEFAULT });
  const h = await historyRig([5, 6], ['historyAround']);
  expect(h.history.window({ type: 'start' })).toEqual({ turns: 10 });
  useUiPrefs.getState().setHistoryTurns(25);

  expect(await h.history.load('a3')).toBe(true);
  expect(await h.history.load('a3')).toBe(true);

  expect(h.historyPage.mock.calls.map(([params]) => params)).toEqual([
    { sessionId: CHAT_ID, before: 'u5', turns: 25, untilItemId: 'a3' },
  ]);
  expect(h.liveIds()).toEqual(ids(3, 4, 5, 6));
  expect(h.state()).toMatchObject({ hasMore: true, loading: false });
  expect(h.history.window({ type: '_mainframe.dev/revision', epoch: 'e', revision: 2 })).toEqual({
    floorItemId: 'u3',
    turns: 25,
  });
});

const inContainer = (containerId: string, meta: object = {}) => ({
  _meta: { '_mainframe.dev': { containerId, ...meta } },
});
const task: SessionUpdate = {
  sessionUpdate: 'tool_call_update',
  toolCallId: 'tool:task',
  title: 'Task',
  ...inContainer('root', { sourceToolCallId: 'task', subagent: true }),
};
const taskReply: SessionUpdate = {
  sessionUpdate: 'agent_message',
  messageId: 'reply',
  content: [],
  ...inContainer('task', { parentToolCallId: 'tool:task' }),
};
const thought: SessionUpdate = {
  sessionUpdate: 'agent_thought',
  messageId: 'earlier',
  content: [{ type: 'text', text: 'earlier' }],
  ...inContainer('partial'),
};
const tail: SessionUpdate = { ...thought, sessionUpdate: 'agent_message', messageId: 'tail' };

it.each<
  [string, SessionUpdate[], { target: string; context: boolean; floor: [string, string]; page: SessionUpdate[] }]
>([
  [
    'a container whose end is loaded',
    [tail],
    { target: 'partial', context: false, floor: ['tail', 'earlier'], page: [thought] },
  ],
  ['a card held only as context', turns(1), { target: 'u1', context: true, floor: ['a1', 'u1'], page: [] }],
  [
    'a task held only as context',
    [task, taskReply],
    { target: 'task', context: true, floor: ['reply', 'tool:task'], page: [] },
  ],
  [
    'a task not held at all',
    [taskReply],
    { target: 'task', context: false, floor: ['reply', 'tool:task'], page: [task] },
  ],
])('pages through to %s', async (_name, held, { target, context, floor: [before, after], page }) => {
  const h = await historyRig([], ['historyAround']);
  for (const update of held) h.client.emitUpdate(CHAT_ID, update);
  h.history.reset({ hasMore: true, floorItemId: before });
  h.historyPage.mockImplementationOnce(async (_params, apply) =>
    apply({ hasMore: false, floorItemId: after, updates: page }),
  );
  expect(h.history.isContextItem(target)).toBe(context);

  expect(await h.history.load(target)).toBe(true);

  expect(h.historyPage.mock.calls.map(([params]) => params.untilItemId)).toEqual([target]);
  expect(h.history.isContextItem(target)).toBe(false);
});

it.each<[string, (h: HistoryRig) => void]>([
  ['a replay moved the floor', (h) => h.history.reset({ hasMore: true, floorItemId: 'u6' })],
  ['the chat was left', (h) => h.plane.detach()],
])('drops a page that arrives after %s', async (_name, meanwhile) => {
  const h = await historyRig();
  const arrived = deferred<void>();
  h.historyPage.mockImplementationOnce(async (_params, apply) => {
    await arrived.promise;
    apply({ hasMore: false, floorItemId: 'u3', updates: turns(3, 4) });
  });
  const loading = h.history.load();

  meanwhile(h);
  arrived.resolve();
  await loading;

  expect(h.published()).toEqual([]);
});

it('does not page behind an unfinished resume', async () => {
  const h = await historyRig();
  h.client.nextResumeMeta = { history: { hasMore: true, floorItemId: 'u5' } };
  const resuming = h.plane.reattach();
  expect(await h.history.load()).toBe(false);
  expect(h.historyPage).not.toHaveBeenCalled();

  await flushMicrotasks();
  h.complete();
  await resuming;
  expect(await h.history.load()).toBe(true);
});

it('asks again once for a stale page, then reports it; a refused request reports and rejects', async () => {
  const h = await historyRig([5, 6], ['historyAround']);
  const { loadGeneration } = h.history;
  const stale: HistoryPageResult = { hasMore: true, stale: true, floorItemId: 'u5' };
  h.historyPage.mockImplementation(async (_params, apply) => apply(stale));

  expect(await h.history.load('a1')).toBe(false);
  expect(h.historyPage).toHaveBeenCalledTimes(2);
  expect(h.state()).toMatchObject({ hasMore: true, loading: false, error: 'Could not load earlier messages' });

  h.historyPage.mockRejectedValueOnce(new Error('disconnected'));
  await expect(h.history.load()).rejects.toThrow('disconnected');
  expect(h.state()).toMatchObject({ loading: false, error: 'disconnected' });

  // Only an overtaken load moves the generation: that is how a caller tells it from one that ended.
  expect(h.history.loadGeneration).toBe(loadGeneration);
  h.history.invalidate();
  expect(h.history.loadGeneration).not.toBe(loadGeneration);
});

it('follows the floor a stale page carries when the daemon is ahead', async () => {
  const h = await historyRig([3, 4, 5, 6]);
  h.daemon.floor = 'u5';

  expect(await h.history.load()).toBe(true);

  expect(h.historyPage.mock.calls.map(([params]) => params.before)).toEqual(['u3', 'u5']);
  expect(h.liveIds()).toEqual(ids(3, 4, 5, 6));
  expect(h.state()).toMatchObject({ floorItemId: 'u3' });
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
